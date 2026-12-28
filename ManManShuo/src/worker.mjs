import { archiveFormat, categories, emptyMemory, idPattern, imageExtensions, imageType,
    insertMemory, memoryValues, photoLimit, validDate } from "./data.mjs";
import { clearSession, loginAllowed, matchesSecret, newSession, roleFor, settingsReady } from "./auth.mjs";
import { archiveView, backupView, editorView, homeView, loginView, messageView, readView } from "./views.mjs";

// Keep the Origin header for same-site login form submissions.

const privateHeaders = {
    "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "same-origin",
    "X-Robots-Tag": "noindex, nofollow",
    "Content-Security-Policy": "default-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'"
};
function html(body, status = 200) {
    return new Response(body, { status, headers: { ...privateHeaders, "Content-Type": "text/html; charset=utf-8" } });
}
function json(body, status = 200) {
    return Response.json(body, { status, headers: privateHeaders });
}
function redirect(location, cookie) {
    const headers = new Headers({ ...privateHeaders, Location: location });
    if (cookie) headers.set("Set-Cookie", cookie);
    return new Response(null, { status: 303, headers });
}
function problem(status, title, message, role = null) {
    return html(messageView(title, message, role), status);
}
const missing = role => problem(404, "找不到这篇回忆", "它可能还没有分享，或者链接已经失效。", role);
const denied = role => problem(403, "这页需要写作者身份", "家人可以阅读已经分享的回忆。", role);
const stringField = (form, key) => typeof form.get(key) === "string" ? form.get(key) : "";

async function photoResponse(key, env) {
    const object = await env.PHOTOS.get(key);
    if (!object || !Object.hasOwn(imageExtensions, object.httpMetadata?.contentType))
        return json({ message: "照片找不到了。" }, 404);
    return new Response(object.body, { headers: {
        ...privateHeaders, "Content-Type": object.httpMetadata.contentType, "Content-Length": String(object.size)
    } });
}

async function backup(request, env, pathname) {
    const authorization = request.headers.get("Authorization");
    const token = typeof env.BACKUP_TOKEN === "string" && env.BACKUP_TOKEN.length >= 32
        && authorization?.startsWith("Bearer ") && await matchesSecret(authorization.slice(7), env.BACKUP_TOKEN);
    if (!token && await roleFor(request, env) !== "author") return json({ message: "需要写作者身份。" }, 403);
    if (pathname === "/api/backup") {
        const result = await env.DB.prepare("SELECT * FROM memories ORDER BY updated_at DESC, id").all();
        return json({ format: archiveFormat, exportedAt: new Date().toISOString(), memories: result.results });
    }
    const key = pathname.slice("/api/backup/photo/".length);
    return idPattern.test(key) ? photoResponse(key, env) : json({ message: "照片找不到了。" }, 404);
}

async function polish(request, env) {
    if (typeof env.DEEPSEEK_API_KEY !== "string" || !env.DEEPSEEK_API_KEY.trim())
        return json({ message: "AI 整理还没有配置好，请联系管理员。" }, 503);
    let payload;
    try { payload = await request.json(); } catch { return json({ message: "请重新提交要整理的文字。" }, 400); }
    const body = typeof payload?.body === "string" ? payload.body : "";
    if (!body.trim()) return json({ message: "请先输入一些文字，再请 AI 整理。" }, 400);
    if (body.length > 20000) return json({ message: "文字太长了，请分段整理。" }, 400);
    const response = await fetch("https://api.deepseek.com/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + env.DEEPSEEK_API_KEY },
        body: JSON.stringify({ model: "deepseek-chat", temperature: 0.3, messages: [
            { role: "system", content: "你是家庭回忆录编辑。请在保留原意、人物、时间和事实的前提下，整理段落并润色表达。不要编造原文没有的信息，不要删掉重要细节，保留真诚自然的口吻。只返回整理后的正文，不要解释过程。" },
            { role: "user", content: body }
        ] })
    });
    if (!response.ok) return json({ message: "AI 暂时没有回应，请稍后再试。" }, 502);
    const result = await response.json();
    const text = result?.choices?.[0]?.message?.content;
    return typeof text === "string" && text.trim() ? json({ text: text.trim() }) : json({ message: "AI 没有返回整理结果。" }, 502);
}

async function save(request, env) {
    const wantsJson = request.headers.get("Accept")?.includes("application/json");
    const declaredSize = Number(request.headers.get("Content-Length"));
    const maximum = photoLimit + 256 * 1024;
    if (declaredSize > maximum)
        return wantsJson ? json({ message: "照片超过 8 MB，请选一张较小的照片。" }, 413)
            : problem(413, "照片太大了", "请返回编辑页，选择一张不超过 8 MB 的照片。", "author");
    let form;
    try {
        // Buffer only a bounded form, including requests with no Content-Length.
        const reader = request.body?.getReader();
        if (!reader) throw new Error("Missing form");
        const chunks = [];
        let size = 0;
        while (true) {
            const {done, value} = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > maximum) {
                await reader.cancel();
                return wantsJson ? json({ message: "照片超过 8 MB，请选一张较小的照片。" }, 413)
                    : problem(413, "照片太大了", "请返回编辑页，选择一张较小的照片。", "author");
            }
            chunks.push(value);
        }
        form = await new Response(new Blob(chunks), { headers: { "Content-Type": request.headers.get("Content-Type") || "" } }).formData();
    } catch {
        return wantsJson ? json({message:"请重新提交这篇回忆。"}, 400)
            : problem(400, "打开表单时出了点问题", "请返回上一页再试。", "author");
    }
    const id = stringField(form, "id");
    const versionField = stringField(form, "version");
    const version = Number(versionField);
    if (!idPattern.test(id) || !/^\d+$/.test(versionField) || !Number.isSafeInteger(version))
        return json({ message: "回忆编号有误，请重新打开页面。" }, 400);

    const operation = stringField(form, "operation");
    const current = await env.DB.prepare("SELECT * FROM memories WHERE id = ?").bind(id).first();
    const row = {
        ...(current ?? emptyMemory(id)), version,
        title: stringField(form, "title").trim(), body: stringField(form, "body"),
        category: stringField(form, "category"), memory_date: stringField(form, "memory_date"),
        photo_caption: stringField(form, "photo_caption").trim()
    };
    const fail = (status, message) => wantsJson ? json({message}, status)
        : html(editorView(row, "", message, status === 409), status);
    if ((current?.version ?? 0) !== version)
        return fail(409, "这篇回忆在另一个页面更新过。请先复制这里的文字，再重新打开回忆。");
    if (!["autosave","save","share","unshare","remove-photo"].includes(operation)
        || row.title.length > 120 || row.body.length > 20000 || row.photo_caption.length > 160
        || (row.category && !categories.includes(row.category)) || !validDate(row.memory_date))
        return fail(400, "部分内容太长或日期有误，请检查后再保存。");

    let newPhoto;
    let uploadedBytes;
    const picture = form.get("picture");
    if (picture instanceof File && picture.size > 0 && (operation === "save" || operation === "share")) {
        if (picture.size > photoLimit) return fail(400, "照片超过 8 MB，请选一张较小的照片。");
        uploadedBytes = new Uint8Array(await picture.arrayBuffer());
        const type = imageType(uploadedBytes);
        if (!type) return fail(400, "请选择 JPG、PNG 或 WebP 照片。");
        newPhoto = crypto.randomUUID();
        row.photo_key = newPhoto;
        row.photo_type = type;
    }
    if (operation === "remove-photo") {
        row.photo_key = null;
        row.photo_type = null;
        row.photo_caption = "";
    }
    const hasStory = row.title || row.body.trim() || row.photo_key;
    if (operation === "share" && !hasStory) return fail(400, "请先写几句话或加一张照片，再分享给家人。");
    row.shared = Number(Boolean(hasStory && operation !== "unshare" && (operation === "share" || current?.shared)));
    row.version = version + 1;
    row.updated_at = new Date().toISOString();

    if (newPhoto)
        await env.PHOTOS.put(newPhoto, uploadedBytes, { httpMetadata: { contentType: row.photo_type } });

    // Immutable old photos let a backup finish if the author replaces a photo during export.
    // Leave a newly written object in storage on ambiguous database errors so committed rows remain readable.
    const result = current
        ? await env.DB.prepare(`UPDATE memories SET title=?,body=?,category=?,memory_date=?,updated_at=?,
            version=?,shared=?,photo_key=?,photo_type=?,photo_caption=? WHERE id=? AND version=?`)
            .bind(...memoryValues(row).slice(1), id, version).run()
        : await env.DB.prepare(insertMemory + " ON CONFLICT(id) DO NOTHING").bind(...memoryValues(row)).run();
    if (result.meta.changes !== 1) {
        if (newPhoto) await env.PHOTOS.delete(newPhoto);
        row.version = version;
        return fail(409, "这篇回忆刚刚在另一个页面更新了。请先复制这里的文字，再重新打开回忆。");
    }

    const message = { share: "已经分享给家人。", unshare: "已收回分享，现在只有您能看。",
        "remove-photo": "照片已移除。" }[operation] || "已经保存好了。";
    const editUrl = "/memories/" + id + "/edit";
    return wantsJson ? json({ version: row.version, shared: Boolean(row.shared), message, editUrl })
        : redirect(editUrl + "?saved=" + encodeURIComponent(operation));
}

async function login(request, env) {
    if (!await loginAllowed(request, env)) return html(loginView("尝试次数较多，请过几分钟后再试。"), 429);
    if (!(request.headers.get("Content-Type") || "").startsWith("application/x-www-form-urlencoded"))
        return html(loginView("请从登录页面提交。"), 400);
    const reader = request.body?.getReader();
    if (!reader) return html(loginView("请输入密码。"), 400);
    const decoder = new TextDecoder();
    let text = "";
    while (true) {
        const {value, done} = await reader.read();
        if (done) break;
        text += decoder.decode(value, {stream: true});
        if (text.length > 4096) {
            await reader.cancel();
            return html(loginView("密码太长了。"), 400);
        }
    }
    const data = new URLSearchParams(text + decoder.decode());
    const role = data.get("role");
    const secret = role === "author" ? env.AUTHOR_PASSWORD : role === "family" ? env.FAMILY_PASSWORD : null;
    if (!await matchesSecret(data.get("password"), secret))
        return html(loginView("密码不正确，请检查所选身份再试一次。", role === "family"), 401);
    return redirect("/", await newSession(request, env, role));
}

async function list(env, role, category = "", limit = false) {
    const conditions = [];
    if (role === "family") conditions.push("shared = 1");
    if (category) conditions.push("category = ?");
    const query = "SELECT * FROM memories" + (conditions.length ? " WHERE " + conditions.join(" AND ") : "")
        + " ORDER BY updated_at DESC,id" + (limit ? " LIMIT 3" : "");
    const statement = env.DB.prepare(query);
    return (await (category ? statement.bind(category) : statement).all()).results;
}

async function route(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (request.method === "GET" && /^\/(site\.css|editor\.js|backup-client\.mjs|book\.mjs|zip\.mjs)$/.test(path))
        return env.ASSETS.fetch(request);
    if (!settingsReady(env))
        return problem(503, "回忆录还没有设置好", "请联系为您开通网站的家人。");
    if (request.method === "POST" && request.headers.get("Origin") !== url.origin)
        return json({ message: "请重新打开网站后再提交。" }, 403);
    if (path === "/api/polish" && request.method === "POST")
        return roleFor(request, env).then(role => role === "author" ? polish(request, env) : denied(role));
    if (request.method === "GET" && (path === "/api/backup" || path.startsWith("/api/backup/photo/")))
        return backup(request, env, path);
    if (path === "/login" && request.method === "GET") return html(loginView());
    if (path === "/login" && request.method === "POST") return login(request, env);

    const role = await roleFor(request, env);
    if (!role) return redirect("/login");
    if (path === "/logout" && request.method === "POST") return redirect("/login", await clearSession(request, env));
    if (path === "/save" && request.method === "POST") return role === "author" ? save(request, env) : denied(role);
    if (request.method !== "GET") return json({message:"此操作不可用。"}, 405);

    if (path === "/") return html(homeView(await list(env, role, "", true), role));
    if (path === "/memories") {
        const requested = url.searchParams.get("category");
        const category = categories.includes(requested) ? requested : "";
        return html(archiveView(await list(env, role, category), role, category));
    }
    if (path === "/write") return role === "author" ? html(editorView(emptyMemory())) : denied(role);
    if (path === "/backup") return role === "author" ? html(backupView()) : denied(role);

    const match = /^\/memories\/([^/]+)(?:\/(edit|photo))?$/.exec(path);
    if (!match || !idPattern.test(match[1])) return missing(role);
    const [, id, subpage] = match;
    if (subpage === "edit" && role !== "author") return denied(role);
    const row = await env.DB.prepare("SELECT * FROM memories WHERE id = ?").bind(id).first();
    if (!row || (role === "family" && !row.shared)) return missing(role);
    if (subpage === "photo") return row.photo_key ? photoResponse(row.photo_key, env) : missing(role);
    if (subpage === "edit") {
        const operation = url.searchParams.get("saved");
        const message = { share: "已经分享给家人。", unshare: "已收回分享，现在只有您能看。",
            "remove-photo": "照片已移除。", save: "已经保存好了。" }[operation];
        return html(editorView(row, typeof message === "string" ? message : ""));
    }
    return html(readView(row, role));
}

export default {
    async fetch(request, env) {
        try {
            return await route(request, env);
        } catch (error) {
            // Avoid including family content or submitted credentials in runtime logs.
            console.error("Memoir request failed:", error?.name || "Error");
            return request.headers.get("Accept")?.includes("application/json")
                ? json({ message: "这次还没能完成保存。请保留页面，稍后再试。" }, 500)
                : problem(500, "这一页暂时打不开", "如果正在写，请先保留原来的页面。");
        }
    }
};


