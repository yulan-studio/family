import { mkdir, readFile, rename, rm, rmdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { archiveFormat, imageType, insertMemory, memoryValues, photoLimit, validMemory } from "../src/data.mjs";
import { book, photoName } from "../public/book.mjs";

export function checkArchive(archive) {
    if (archive?.format !== archiveFormat || !Number.isFinite(Date.parse(archive.exportedAt))
        || !Array.isArray(archive.memories) || !archive.memories.every(validMemory))
        throw Error("备份格式不正确。");
    const ids = new Set();
    const photos = new Map();
    for (const row of archive.memories) {
        if (ids.has(row.id)) throw Error("备份中有重复的回忆编号。");
        ids.add(row.id);
        if (!row.photo_key) continue;
        if (photos.has(row.photo_key) && photos.get(row.photo_key).photo_type !== row.photo_type)
            throw Error("备份内照片格式冲突。");
        photos.set(row.photo_key, row);
    }
    return photos;
}

export function checkPhoto(bytes, type) {
    if (!bytes.length || bytes.length > photoLimit || imageType(bytes) !== type)
        throw Error("备份中的照片类型不符或大小有误。");
}

export async function stage(destination, write) {
    const target = resolve(destination);
    const staging = target + ".partial-" + crypto.randomUUID();
    await mkdir(dirname(target), {recursive:true});
    await mkdir(staging);
    try {
        await write(staging);
        // If the destination already exists, fail before attempting to replace it.
        await mkdir(target);
        await rmdir(target);
        await rename(staging, target);
    } finally {
        await rm(staging, {recursive:true, force:true});
    }
    return target;
}

export async function createArchive(destination, archive, fetchPhoto) {
    const photos = checkArchive(archive);
    return stage(destination, async folder => {
        await mkdir(join(folder, "photos"));
        for (const row of photos.values()) {
            const bytes = await fetchPhoto(row);
            checkPhoto(bytes, row.photo_type);
            await writeFile(join(folder,photoName(row)),bytes,{mode:0o600});
        }
        await writeFile(join(folder,"memories.json"), JSON.stringify(archive,null,2), {mode:0o600});
        await writeFile(join(folder,"index.html"),book(archive),{mode:0o600});
    });
}

export const migration = () => readFile(new URL("../migrations/0001_initial.sql",import.meta.url),"utf8");

export async function restore(source, destination) {
    const archive = JSON.parse(await readFile(join(source,"memories.json"),"utf8"));
    const photos = checkArchive(archive);
    const schema = await migration();
    return stage(destination, async folder => {
        await mkdir(join(folder,"photos"));
        for (const row of photos.values()) {
            const bytes = await readFile(join(source,photoName(row)));
            checkPhoto(bytes,row.photo_type);
            await writeFile(join(folder,"photos",row.photo_key),bytes,{mode:0o600});
        }
        const db = new DatabaseSync(join(folder,"memoirs.sqlite"));
        try {
            db.exec(schema);
            const insert = db.prepare(insertMemory);
            db.exec("BEGIN");
            for (const row of archive.memories) insert.run(...memoryValues(row));
            db.exec("COMMIT");
        } finally {
            db.close();
        }
    });
}


