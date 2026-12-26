import { createServer } from "node:http";
import { Readable } from "node:stream";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import worker from "../src/worker.mjs";
import { idPattern, imageType } from "../src/data.mjs";
import { settingsReady } from "../src/auth.mjs";
import { migration, restore } from "./archive.mjs";

const files = { "/site.css":"text/css", "/editor.js":"text/javascript", "/backup-client.mjs":"text/javascript",
    "/zip.mjs":"text/javascript", "/book.mjs":"text/javascript" };
const publicFolder = fileURLToPath(new URL("../public/", import.meta.url));

export async function createLocal(dataPath, variables) {
    const photos = join(dataPath,"photos");
    await mkdir(photos,{recursive:true});
    const db = new DatabaseSync(join(dataPath,"memoirs.sqlite"));
    db.exec(await migration());
    const prepare = (sql, values = []) => ({
        sql, values,
        bind: (...bound) => prepare(sql,bound),
        first: async () => db.prepare(sql).get(...values) ?? null,
        all: async () => ({results:db.prepare(sql).all(...values)}),
        run: async () => ({meta:{changes:db.prepare(sql).run(...values).changes}})
    });
    const env = {
        ...variables,
        DB:{ prepare, async batch(statements) {
            db.exec("BEGIN");
            try {
                const results = statements.map(({sql,values}) => ({meta:{changes:db.prepare(sql).run(...values).changes}}));
                db.exec("COMMIT");
                return results;
            } catch (error) { db.exec("ROLLBACK"); throw error; }
        }},
        PHOTOS:{
            async put(key, body) {
                if (!idPattern.test(key)) throw Error("Invalid photo key");
                await writeFile(join(photos,key),body,{flag:"wx",mode:0o600});
            },
            async get(key) {
                if (!idPattern.test(key)) return null;
                try {
                    const bytes = await readFile(join(photos,key));
                    return {body:bytes, size:bytes.length,httpMetadata:{contentType:imageType(bytes)}};
                } catch (error) { if (error.code === "ENOENT") return null; throw error; }
            },
            async delete(key) {
                if (!idPattern.test(key)) throw Error("Invalid photo key");
                await unlink(join(photos,key)).catch(error => { if (error.code !== "ENOENT") throw error; });
            }
        },
        ASSETS:{
            async fetch(request) {
                const path = new URL(request.url).pathname;
                if (!Object.hasOwn(files,path)) return new Response(null,{status:404});
                const data = await readFile(join(publicFolder,path.slice(1)));
                return new Response(data,{headers:{"Content-Type":files[path] + "; charset=utf-8"}});
            }
        }
    };
    return {env, close:() => db.close()};
}

export async function listen(data, port, variables) {
    if (!settingsReady(variables)) throw Error("请填写两组不同的密码，每组至少 14 字符。");
    const publicOrigin = variables.SITE_ORIGIN ? new URL(variables.SITE_ORIGIN) : null;
    if (publicOrigin && (publicOrigin.protocol !== "https:" || publicOrigin.pathname !== "/" ||
        publicOrigin.username || publicOrigin.password || publicOrigin.search || publicOrigin.hash))
        throw Error("SITE_ORIGIN 必须是公开网站的 HTTPS 根地址。");
    const local = await createLocal(data,variables);
    const server = createServer(async (incoming,outgoing) => {
        try {
            // Trust only the configured HTTPS origin or an exact loopback host.
            const address = server.address();
            const allowedHosts = publicOrigin ? [publicOrigin.host] : ["127.0.0.1:" + address.port, "localhost:" + address.port];
            if (!allowedHosts.includes(incoming.headers.host)) {
                outgoing.writeHead(400).end();
                return;
            }
            const origin = publicOrigin?.origin ?? "http://" + incoming.headers.host;
            if (!incoming.url?.startsWith("/") || incoming.url.startsWith("//")) {
                outgoing.writeHead(400).end();
                return;
            }
            const request = new Request(origin + incoming.url,{
                method:incoming.method,headers:incoming.headers,
                ...(incoming.method === "GET" || incoming.method === "HEAD" ? {} : {body:Readable.toWeb(incoming),duplex:"half"})
            });
            const response = await worker.fetch(request,local.env);
            outgoing.writeHead(response.status,Object.fromEntries(response.headers));
            if (response.body) Readable.fromWeb(response.body).pipe(outgoing);
            else outgoing.end();
        } catch {
            if (!outgoing.headersSent) outgoing.writeHead(500);
            outgoing.end();
        }
    });
    try {
        await new Promise((done,fail) => server.once("error",fail).listen(port,"127.0.0.1",done));
    } catch (error) {
        local.close();
        throw error;
    }
    server.once("close",local.close);
    return server;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
    const [command, first, second] = process.argv.slice(2);
    try {
        if (command === "restore") {
            if (!first || !second) throw Error("请提供备份文件夹和一个尚未存在的恢复目录。");
            console.log("已恢复到：" + await restore(first,second));
        } else {
            const path = resolve(command || ".local");
            const server = await listen(path,Number(first || 8788),process.env);
            console.log("打开 http://127.0.0.1:" + server.address().port);
        }
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
}



