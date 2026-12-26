import { book, photoName } from "./book.mjs";
import { zip } from "./zip.mjs";

const button = document.querySelector("#download-backup");
const status = document.querySelector("#backup-status");
const encoder = new TextEncoder();
const totalLimit = 120 * 1024 * 1024;

button.addEventListener("click", async () => {
    button.disabled = true;
    status.textContent = "正在准备备份……";
    try {
        const response = await fetch("/api/backup", {cache:"no-store"});
        if (!response.ok) throw Error("无法取得备份，请重新登录再试。");
        const archive = await response.json();
        const photos = new Map(archive.memories.filter(row => row.photo_key).map(row => [row.photo_key, row]));
        const files = [];
        let total = 0;
        for (const row of photos.values()) {
            status.textContent = "正在备份照片（" + (files.length + 1) + " / " + photos.size + "）……";
            const photo = await fetch("/api/backup/photo/" + row.photo_key, {cache:"no-store"});
            if (!photo.ok) throw Error("有一张照片没能下载。请稍后再试。");
            const data = new Uint8Array(await photo.arrayBuffer());
            total += data.length;
            if (total > totalLimit) throw Error("照片较多，请用电脑上的自动备份工具保存完整资料。");
            files.push({name:photoName(row), data});
        }
        files.push(
            {name:"memories.json", data:encoder.encode(JSON.stringify(archive, null, 2))},
            {name:"index.html", data:encoder.encode(book(archive))}
        );
        const link = document.createElement("a");
        const url = URL.createObjectURL(zip(files));
        link.href = url;
        link.download = "ManManShuo-" + archive.exportedAt.replace(/[:.]/g,"-") + ".zip";
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        status.textContent = "备份已准备好，请检查浏览器的下载记录。";
    } catch (error) {
        status.textContent = error.message || "备份没有完成，请稍后重试。";
    } finally {
        button.disabled = false;
    }
});

