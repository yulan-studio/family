export const extensions = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export const escape = (value = "") => String(value).replace(/[&<>"']/g, character =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);

export const photoName = memory => "photos/" + memory.photo_key + "." + extensions[memory.photo_type];

export function book(archive) {
    const e = escape;
    return `<!doctype html><html lang="zh-Hans"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>慢慢说 · 家庭回忆录</title>
<style>body{font:1.15rem/1.8 system-ui,sans-serif;color:#34271f;background:#f7f0e5;margin:auto;max-width:48rem;padding:1rem}
article{background:#fffdf8;padding:1.25rem;margin:1rem 0;border:1px solid #dfcdbc;border-radius:1rem}
.text{white-space:pre-wrap;overflow-wrap:anywhere}figure{margin:1rem 0}img{max-width:100%;height:auto}.meta{color:#665247}</style>
<h1>慢慢说 · 家庭回忆录</h1><p>备份时间 ${e(archive.exportedAt)}。包含私密回忆，请妥善保存。</p>
${archive.memories.map(row => `<article><h2>${e(row.title || "回忆")}</h2>
<p class="meta">${e([row.category, row.memory_date].filter(Boolean).join(" · "))}</p>
<div class="text">${e(row.body)}</div>${row.photo_key ? `<figure>
<img src="${e(photoName(row))}" alt="${e(row.photo_caption || "回忆里的照片")}" loading="lazy">
${row.photo_caption ? "<figcaption>" + e(row.photo_caption) + "</figcaption>" : ""}</figure>` : ""}
<p class="meta">${row.shared ? "已分享给家人" : "仅自己可见"}</p></article>`).join("")}</html>`;
}

