import { readFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createArchive } from "./archive.mjs";
import { photoLimit } from "../src/data.mjs";

export function verifiedOrigin(value) {
    const url = new URL(value);
    const local = ["127.0.0.1","localhost","[::1]"].includes(url.hostname);
    if ((url.protocol !== "https:" && !(local && url.protocol === "http:")) || url.username || url.password ||
        url.pathname !== "/" || url.search || url.hash) throw Error("请填写网站根地址，线上地址需要 HTTPS。");
    return url.origin;
}

export async function downloadBackup({origin, token, folder}) {
    const base = verifiedOrigin(origin);
    if (typeof token !== "string" || token.length < 32 || token.length > 256 || !isAbsolute(folder))
        throw Error("备份令牌或目标目录有误，目标目录必须是绝对路径。");
    async function request(path) {
        const response = await fetch(base + path, { headers: {Authorization:"Bearer " + token,Accept:"application/json"},
            redirect:"error",signal:AbortSignal.timeout(60000) });
        if (!response.ok) throw Error("服务器没有完成备份请求（HTTP " + response.status + "）。");
        return response;
    }
    const archive = await (await request("/api/backup")).json();
    const suffix = new Date().toISOString().replace(/[:.]/g,"-");
    return createArchive(join(folder,"ManManShuo-" + suffix), archive, async row => {
        const response = await request("/api/backup/photo/" + row.photo_key);
        if (response.headers.get("Content-Type") !== row.photo_type
            || Number(response.headers.get("Content-Length")) > photoLimit)
            throw Error("照片头部信息与备份不一致。");
        return new Uint8Array(await response.arrayBuffer());
    });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
    try {
        const config = process.argv[2];
        if (!config) throw Error("请提供备份配置 JSON 的路径。");
        const destination = await downloadBackup(JSON.parse(await readFile(config,"utf8")));
        console.log("备份成功：" + destination);
    } catch (error) {
        console.error("备份失败：" + error.message);
        process.exitCode = 1;
    }
}

