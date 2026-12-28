import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { downloadBackup } from "../tools/backup.mjs";
import { restore } from "../tools/archive.mjs";
import { listen } from "../tools/local.mjs";
import { zip } from "../public/zip.mjs";

import { settingsReady } from "../src/auth.mjs";

test("author and family passwords require four characters and must differ", () => {
    const ready = (AUTHOR_PASSWORD, FAMILY_PASSWORD) => settingsReady({ AUTHOR_PASSWORD, FAMILY_PASSWORD });
    assert.ok(ready("0123", "4567"));
    assert.ok(!ready("123", "4567"));
    assert.ok(!ready("0123", "456 "));
    assert.ok(!ready("0123", "0123"));
});

const env = {
    AUTHOR_PASSWORD: "local-test-author-password-only",
    FAMILY_PASSWORD: "local-test-family-password-only",
    BACKUP_TOKEN: "local-test-backup-token-not-for-deployment"
};
const tinyPng = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lN8AAAAASUVORK5CYII=", "base64");

class Client {
    constructor(origin) { this.origin = origin; }
    async call(path, options = {}) {
        const headers = new Headers(options.headers);
        if (this.cookie) headers.set("Cookie",this.cookie);
        if (options.method === "POST" && !headers.has("Origin")) headers.set("Origin",this.origin);
        const response = await fetch(this.origin + path,{...options,headers,redirect:"manual"});
        const cookie = response.headers.get("Set-Cookie");
        if (cookie) this.cookie = cookie.split(";")[0];
        return response;
    }
    async login(role, password) {
        const response = await this.call("/login",{method:"POST",body:new URLSearchParams({role,password})});
        assert.equal(response.status,303);
        assert.equal(response.headers.get("Location"),"/");
        assert.match(this.cookie,/^manmanshuo_session=[a-f0-9]{64}$/);
    }
    async save(id, version, fields, operation, expected = 200) {
        const body = new FormData();
        body.set("id",id);
        body.set("version",String(version));
        body.set("operation",operation);
        for (const [name,value] of Object.entries(fields)) body.set(name,value);
        const response = await this.call("/save",{method:"POST",headers:{Accept:"application/json"},body});
        const data = await response.json();
        assert.equal(response.status, expected, JSON.stringify(data));
        return data;
    }
}

test("family permissions, draft saves, private photos, offsite export and independent SQLite recovery", async t => {
    const root = await mkdtemp(join(tmpdir(),"manmanshuo-test-"));
    const servers = [];
    t.after(async () => {
        for (const server of servers) {
            const closed = once(server,"close");
            server.close();
            await closed;
        }
        await rm(root,{recursive:true,force:true});
    });
    const external = process.env.MEMOIR_TEST_ORIGIN;
    const start = async path => {
        const server = await listen(path,0,env);
        servers.push(server);
        return "http://127.0.0.1:" + server.address().port;
    };
    const origin = external || await start(join(root,"original"));
    const anonymous = new Client(origin);
    const author = new Client(origin);
    const family = new Client(origin);
    const uuid = crypto.randomUUID();
    const privateId = crypto.randomUUID();
    const text = {title:"桂花树 " + uuid,body:"院子里有一棵桂花树。\n我还记得它的香味。",category:"从前的故事",memory_date:"1970-03-08"};
    const editorPath = "/memories/" + uuid + "/edit";
    const readPath = "/memories/" + uuid;
    const picturePath = readPath + "/photo";

    assert.equal((await anonymous.call("/")).headers.get("location"),"/login");
    assert.equal((await anonymous.call("/api/backup")).status,403);
    assert.equal((await anonymous.call("/login", {method:"POST",headers:{Origin:"https://other.invalid"}})).status,403);
    assert.equal((await anonymous.call("/login",{method:"POST",body:new URLSearchParams({role:"author",password:"wrong"})})).status,401);
    await author.login("author",env.AUTHOR_PASSWORD);
    await family.login("family",env.FAMILY_PASSWORD);
    assert.equal((await family.call("/write")).status,403);
    assert.equal((await family.call("/api/backup")).status,403);
    assert.match(await (await author.call("/write")).text(),/开始写后会自动保存/);
    assert.equal((await author.call("/book.mjs")).status,200);

    const draft = await author.save(uuid,0,text,"autosave");
    assert.equal(draft.version,1);
    assert.equal(draft.editUrl,editorPath);
    await author.save(uuid,0,text,"autosave",409);
    await author.save(uuid,1,{...text,memory_date:"1970-02-31"},"save",400);
    assert.equal((await family.call(readPath)).status,404);
    assert.match(await (await author.call(editorPath)).text(),/我还记得它的香味/);

    const image = new File([tinyPng],"garden.png",{type:"image/png"});
    const invalidImage = new File(["<html>bad</html>"],"garden.png",{type:"image/png"});
    await author.save(uuid,1,{...text,picture:invalidImage},"save",400);
    await author.save(uuid,1,{...text,picture:image,photo_caption:"老院子"},"save");
    assert.equal((await family.call(picturePath)).status,404);
    assert.equal((await author.save(uuid,2,{...text,photo_caption:"老院子"},"share")).shared,true);
    assert.equal((await family.call(readPath)).status,200);
    const served = await family.call(picturePath);
    assert.equal(served.headers.get("Content-Type"),"image/png");
    assert.match(served.headers.get("Cache-Control"),/no-store/);
    assert.deepEqual(Buffer.from(await served.arrayBuffer()),tinyPng);
    assert.ok((await (await family.call("/memories?category="+encodeURIComponent("从前的故事"))).text()).includes(readPath));
    await author.save(privateId,0,{body:"只给自己看 <script>试一试</script>"},"autosave");

    const backup = await downloadBackup({origin,token:env.BACKUP_TOKEN,folder:join(root,"outside-provider")});
    assert.match(await readFile(join(backup,"index.html"),"utf8"),/&lt;script&gt;试一试/);
    const archive = JSON.parse(await readFile(join(backup,"memories.json"),"utf8"));
    assert.equal(archive.memories.find(item => item.id === uuid).shared,1);
    assert.equal(archive.memories.find(item => item.id === privateId).shared,0);
    assert.ok(!JSON.stringify(archive).includes(env.AUTHOR_PASSWORD));

    const portable = zip([{name:"index.html",data:Buffer.from("慢慢说")},{name:"photos/example.png",data:tinyPng}]);
    const zipFile = join(root,"portable.zip");
    await writeFile(zipFile,Buffer.from(await portable.arrayBuffer()));
    const target = join(root,"extracted");
    await mkdir(target);
    const extracted = spawnSync("tar",["-xf",zipFile,"-C",target],{encoding:"utf8"});
    assert.equal(extracted.status,0,extracted.stderr);
    assert.equal(await readFile(join(target,"index.html"),"utf8"),"慢慢说");
    assert.deepEqual(await readFile(join(target,"photos","example.png")),tinyPng);

    await author.save(uuid,3,{...text,photo_caption:"老院子"},"unshare");
    assert.equal((await family.call(readPath)).status,404);
    assert.equal((await family.call(picturePath)).status,404);
    await author.save(uuid,4,{...text},"remove-photo");
    assert.equal((await author.call(picturePath)).status,404);

    const restored = await restore(backup,join(root,"new-site"));
    await assert.rejects(restore(backup,restored),/EEXIST/);
    const restoredOrigin = await start(restored);
    const newFamily = new Client(restoredOrigin), newAuthor = new Client(restoredOrigin);
    assert.equal((await newFamily.call(readPath)).status,303);
    await newFamily.login("family",env.FAMILY_PASSWORD);
    await newAuthor.login("author",env.AUTHOR_PASSWORD);
    assert.equal((await newFamily.call("/memories/" + privateId)).status,404);
    assert.equal((await newAuthor.call("/memories/" + privateId)).status,200);
    assert.match(await (await newFamily.call(readPath)).text(),/我还记得它的香味/);
    assert.deepEqual(Buffer.from(await (await newFamily.call(picturePath)).arrayBuffer()),tinyPng);
    assert.equal((await newFamily.call("/logout",{method:"POST"})).status,303);
    assert.equal((await newFamily.call(readPath)).headers.get("location"),"/login");
});


