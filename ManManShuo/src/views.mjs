import { categories } from "./data.mjs";

export const escape = (value = "") => String(value).replace(/[&<>"']/g, character =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
const e = escape;
const segmenter = new Intl.Segmenter("zh");
const excerpt = (value, length) => {
    const text = value.trim().replace(/\s+/gu, " ");
    let count = 0;
    for (const {index} of segmenter.segment(text)) {
        if (count++ === length) return text.slice(0, index) + "…";
    }
    return text;
};
const titleFor = row => row.title || excerpt(row.body, 23) || "未命名回忆";
const photoURL = row => "/memories/" + row.id + "/photo?v=" + row.version;
const formatDate = date => date.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$1年$2月$3日");
const dateTag = row => row.memory_date ? " · " + e(formatDate(row.memory_date)) : "";
const visibility = row => row.shared ? "已分享给家人" : "仅自己可见";
const image = (row, source = photoURL(row)) =>
    '<img src="' + e(source) + '" alt="' + e(row.photo_caption || "回忆里的照片") + '" loading="lazy">';

export function layout(title, role, content, script = "") {
    return `<!doctype html><html lang="zh-Hans"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(title)} · 慢慢说</title><link rel="stylesheet" href="/site.css"></head>
<body><a class="skip" href="#main">跳到主要内容</a>
<header class="site-header"><div class="shell header-inner"><a class="brand" href="/">慢慢说<span aria-hidden="true">。</span></a>
${role ? '<nav aria-label="主要导航"><a href="/memories">' + (role === "author" ? "我的回忆" : "家人的回忆")
    + '</a><form action="/logout" method="post"><button class="quiet">退出</button></form></nav>' : ""}
</div></header><main id="main" class="shell" tabindex="-1">${content}</main>
<footer class="site-footer shell">慢慢说 · 家庭回忆录</footer>${script}</body></html>`;
}

export function loginView(error = "", family = false) {
    return layout("打开家庭回忆录", null, `<div class="welcome"><section class="welcome-copy">
<p class="kicker">写给家人，也写给自己</p><h1>把日子写下来，<br>留给想念的人。</h1>
<p>几件小事，几段往事，还有一些想留给孩子的话。</p></section>
<section class="paper login-panel"><h2>打开回忆录</h2><form method="post" action="/login">
${error ? '<p class="error" role="alert">' + e(error) + "</p>" : ""}
<label for="role">我来</label><select id="role" name="role"><option value="author">写回忆</option>
<option value="family"${family ? " selected" : ""}>读家人的回忆</option></select>
<label for="password">密码</label><input id="password" name="password" type="password" autocomplete="current-password" required maxlength="256">
<button class="button primary">进去看看</button></form></section></div>`);
}

function cards(rows, role) {
    return '<ul class="cards">' + rows.map(row => `<li class="paper card">
${row.photo_key ? image(row) : ""}<div class="card-copy"><p class="meta">${e(row.category || "回忆")}${dateTag(row)}</p>
<h2><a href="/memories/${e(row.id)}">${e(titleFor(row))}</a></h2>
${row.body ? "<p>" + e(excerpt(row.body, 90)) + "</p>" : ""}
${role === "author" ? '<p class="meta">' + visibility(row) + "</p>" : ""}</div></li>`).join("") + "</ul>";
}

export function homeView(rows, role) {
    const author = role === "author";
    const cover = rows.find(row => row.photo_key);
    return layout("首页", role, `<section class="hero"><div class="hero-copy">
<h1>${author ? "今天，想记下一件什么事？" : "来读一读家里的故事。"}</h1>
<p>${author ? "一件小事、一段往事，或一句想留给孩子的话，都可以。" : "那些记得的小事，想说的话，都留在这里。"}</p>
<div class="actions">${author ? '<a class="button primary" href="/write">写一段</a>' : ""}
<a class="button secondary" href="/memories">${author ? "看看以前写的" : "翻看回忆"}</a></div></div>
${cover ? '<figure class="cover">' + image(cover) + "<figcaption>" + e(titleFor(cover)) + "</figcaption></figure>" : ""}
</section>${rows.length ? '<section class="recent"><h2>最近的回忆</h2>' + cards(rows, role) + "</section>" : ""}`);
}

export function archiveView(rows, role, category) {
    const author = role === "author";
    const heading = author ? "我的回忆" : "家人的回忆";
    const filters = ["", ...categories].map(filter => `<a href="/memories${filter ? "?category=" + encodeURIComponent(filter) : ""}"
${filter === category ? ' aria-current="true"' : ""}>${filter || "全部"}</a>`).join("");
    return layout(heading, role, `<header class="page-heading"><h1>${heading}</h1>
${author ? '<div class="actions"><a class="button primary" href="/write">写一段</a><a class="button secondary" href="/backup">备份回忆</a></div>' : ""}
</header><nav class="filters" aria-label="按类别筛选">${filters}</nav>
${rows.length ? cards(rows, role) : '<p class="paper empty">' + (category ? "这里还没有这一类回忆。" :
    author ? "写下第一件想记住的小事吧。" : "家人分享的回忆会出现在这里。") + "</p>"}`);
}

function story(row, photoLocation = photoURL(row)) {
    return `<p class="meta">${e(row.category || "回忆")}${dateTag(row)}</p><h1>${e(titleFor(row))}</h1>
${row.body ? '<div class="story-body">' + e(row.body) + "</div>" : ""}
${row.photo_key ? '<figure class="story-photo">' + image(row, photoLocation)
    + (row.photo_caption ? "<figcaption>" + e(row.photo_caption) + "</figcaption>" : "") + "</figure>" : ""}`;
}

export function readView(row, role) {
    return layout(titleFor(row), role, `<div class="reading-width"><a class="back" href="/memories">← 返回回忆</a>
<article class="paper story">${story(row)}${role === "author" ? `<div class="actions story-actions">
<a class="button secondary" href="/memories/${e(row.id)}/edit">继续写</a><span class="meta">${visibility(row)}</span></div>` : ""}</article></div>`);
}

export function editorView(row, message = "", error = "", blocked = false) {
    const title = row.version ? "继续写" : "写一段";
    const options = categories.map(category => "<option" + (category === row.category ? " selected" : "") + ">" + category + "</option>").join("");
    const disabled = blocked ? " disabled" : "";
    return layout(title, "author", `<div class="reading-width"><a class="back" href="/memories">← 返回我的回忆</a>
<h1>${title}</h1>${row.version ? "" : '<p class="writing-prompt">如果想找个开头，想一想：小时候，家里谁做饭最好吃？</p>'}
<form id="editor" class="paper editor" action="/save" method="post" enctype="multipart/form-data">
<input name="id" type="hidden" value="${e(row.id)}"><input name="version" type="hidden" value="${row.version}">
${error ? '<p class="error" role="alert">' + e(error) + "</p>" : ""}
<label for="body">想记下的话</label><textarea id="body" name="body" rows="8" maxlength="20000" placeholder="从您想说的地方开始……">
${e(row.body)}</textarea>
<div class="voice-tools"><button id="voice-start" class="button secondary" type="button"${disabled}>🎙️ 开始语音输入</button><button id="voice-stop" class="button secondary" type="button" disabled>停止</button><span id="voice-status" class="meta" role="status">也可以使用手机键盘自带的麦克风听写。</span></div>
<div class="ai-tools"><button id="polish-start" class="button secondary" type="button"${disabled}>✨ AI 整理和润色</button><span id="polish-status" class="meta" role="status">不会自动替换原文。</span></div>
<div id="polish-preview" class="polish-preview" hidden><h2>AI 整理结果</h2><p id="polish-text"></p><button id="polish-apply" class="button secondary" type="button">采用这个结果</button><button id="polish-dismiss" class="button quiet" type="button">保留原文</button></div>
<div class="save-line"><button class="button primary" name="operation" value="save"${disabled}>保存</button>
<p id="save-status" role="status">${e(message || (row.version ? "已打开上次保存的回忆。" : "开始写后会自动保存。"))}</p></div>
<details${row.photo_key || error ? " open" : ""}><summary>加标题、日期或照片</summary><div class="details-fields">
<label for="title">标题 <small>选填</small></label><input id="title" name="title" maxlength="120" value="${e(row.title)}">
<div class="field-grid"><div><label for="category">类别 <small>选填</small></label>
<select id="category" name="category"><option value="">暂不分类</option>${options}</select></div><div>
<label for="date">故事发生的日期 <small>选填</small></label><input id="date" type="date" name="memory_date" value="${e(row.memory_date)}"></div></div>
${row.photo_key ? '<div class="edit-photo">' + image(row) + '</div><button class="button secondary" name="operation" value="remove-photo"' + disabled + '>移除照片</button>' : ""}
<label for="picture">${row.photo_key ? "换一张照片" : "加一张照片"}</label>
<input id="picture" name="picture" type="file" accept="image/jpeg,image/png,image/webp" aria-describedby="photo-help">
<p id="photo-help" class="meta">JPG、PNG 或 WebP，最多 8 MB。选好照片后点「保存」。</p>
<label for="caption">照片说明 <small>选填</small></label><input id="caption" name="photo_caption" value="${e(row.photo_caption)}" maxlength="160">
</div></details>
<section class="sharing"><h2>谁能看这篇回忆？</h2>
<p>${row.shared ? "已经分享给家人。您保存的修改，家人也能看到。" : "目前只有您能看。"}</p>
<button class="button secondary" name="operation" value="${row.shared ? "unshare" : "share"}"${disabled}>${row.shared ? "收回分享" : "分享给家人"}</button>
</section></form></div>`, blocked ? "" : '<script src="/editor.js" defer></script>');
}

export function backupView() {
    return layout("备份回忆", "author", `<div class="reading-width"><a class="back" href="/memories">← 返回我的回忆</a>
<section class="paper story"><h1>备份回忆</h1><p>下载包包括所有文章、原照片和分享状态。解压后，打开 index.html 就能离线阅读。</p>
<p>备份含有您的私密文章，请保存在只有您能访问的地方。</p>
<button class="button primary" id="download-backup">下载完整备份</button><p id="backup-status" role="status"></p></section></div>`,
    '<script type="module" src="/backup-client.mjs"></script>');
}

export function messageView(title, message, role) {
    return layout(title, role, `<section class="paper story reading-width"><h1>${e(title)}</h1>
<p>${e(message)}</p><a class="button primary" href="/">回首页</a></section>`);
}


