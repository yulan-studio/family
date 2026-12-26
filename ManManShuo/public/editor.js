(() => {
    const form = document.querySelector("#editor");
    const status = document.querySelector("#save-status");
    const version = form.elements.version;
    const picture = form.elements.picture;
    let revision = 0;
    let savedRevision = 0;
    let timer;
    let pending = null;
    let manual = false;
    let blocked = false;

    function report(message, error = false) {
        status.textContent = message;
        status.classList.toggle("error", error);
    }

    function schedule() {
        clearTimeout(timer);
        if (manual || blocked || pending || revision === savedRevision) return;
        timer = setTimeout(() => void save("autosave"), 900);
    }

    async function save(operation) {
        const snapshot = revision;
        const data = new FormData(form);
        const reload = operation !== "autosave" && (operation !== "save" || picture.files.length > 0);
        if (!reload) data.delete("picture");
        data.set("operation", operation);
        report("正在保存……");
        if (reload) form.inert = true;

        pending = (async () => {
            try {
                const response = await fetch(form.action, {
                    method: "POST",
                    headers: { Accept: "application/json" },
                    body: data
                });
                if (response.redirected) {
                    blocked = true;
                    report("登录已过期。请先复制这里的文字，再重新登录。", true);
                    return;
                }
                const isJson = response.headers.get("content-type")?.includes("application/json");
                const result = isJson ? await response.json() : {};
                if (!response.ok) {
                    blocked = response.status === 409;
                    report(result.message || "还没保存。请保留这个页面，再点一次「保存」。", true);
                    return;
                }
                version.value = result.version;
                savedRevision = snapshot;
                history.replaceState(null, "", result.editUrl);
                if (reload) {
                    sessionStorage.setItem("memoir-save-status:" + result.editUrl, result.message);
                    picture.value = "";
                    location.reload();
                    return;
                }
                report(revision === savedRevision
                    ? (picture.files.length ? "文字已保存。点「保存」上传照片。" : result.message)
                    : "正在等待保存……");
            } catch {
                report("还没保存。请检查网络，再点一次「保存」。", true);
            } finally {
                pending = null;
                if (reload) form.inert = false;
                if (revision !== snapshot) schedule();
            }
        })();
        return pending;
    }

    const key = "memoir-save-status:" + location.pathname;
    const message = sessionStorage.getItem(key);
    if (message) {
        report(message);
        sessionStorage.removeItem(key);
    }

    form.addEventListener("input", event => {
        if (event.target === picture) {
            if (picture.files.length) report("照片已选好，请点「保存」。");
            return;
        }
        revision++;
        if (!blocked) {
            report("正在等待保存……");
            schedule();
        }
    });

    form.addEventListener("submit", async event => {
        event.preventDefault();
        if (manual || blocked) return;
        manual = true;
        clearTimeout(timer);
        await pending;
        if (!blocked) await save(event.submitter?.value || "save");
        manual = false;
        if (revision !== savedRevision && status.textContent === "正在等待保存……") schedule();
    });

    window.addEventListener("beforeunload", event => {
        if (revision !== savedRevision || picture.files.length) {
            event.preventDefault();
            event.returnValue = "";
        }
    });
})();


