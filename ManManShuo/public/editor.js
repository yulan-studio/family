(() => {
    const form = document.querySelector("#editor");
    const status = document.querySelector("#save-status");
    const version = form.elements.version;
    const picture = form.elements.picture;
    const body = form.elements.body;
    const voiceStart = document.querySelector("#voice-start");
    const voiceStop = document.querySelector("#voice-stop");
    const voiceStatus = document.querySelector("#voice-status");
    const polishStart = document.querySelector("#polish-start");
    const polishStatus = document.querySelector("#polish-status");
    const polishPreview = document.querySelector("#polish-preview");
    const polishText = document.querySelector("#polish-text");
    const polishApply = document.querySelector("#polish-apply");
    const polishDismiss = document.querySelector("#polish-dismiss");
    let revision = 0;
    let savedRevision = 0;
    let timer;
    let pending = null;
    let manual = false;
    let blocked = false;

    // Use the browser's speech recognition when available. No audio is uploaded.
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    let recognition;
    if (voiceStart && SpeechRecognition) {
        recognition = new SpeechRecognition();
        recognition.lang = "zh-CN";
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.onstart = () => { voiceStart.disabled = true; voiceStop.disabled = false; voiceStatus.textContent = "正在听，请说话……"; };
        recognition.onresult = event => {
            for (let index = event.resultIndex; index < event.results.length; index++) {
                const text = event.results[index][0].transcript;
                if (event.results[index].isFinal) {
                    body.value += (body.value && !/[\s\n]$/.test(body.value) ? " " : "") + text;
                    body.dispatchEvent(new Event("input", { bubbles: true }));
                }
            }
        };
        recognition.onerror = event => { voiceStatus.textContent = event.error === "not-allowed" ? "麦克风权限被拒绝，请在浏览器设置中允许麦克风。" : "语音识别暂时不可用，也可以使用手机键盘麦克风。"; };
        recognition.onend = () => {
            voiceStart.disabled = false;
            voiceStop.disabled = true;
            if (voiceStatus.textContent === "正在听，请说话……")
                voiceStatus.textContent = "语音输入已结束，请重新点击“开始语音输入”继续。已经输入的内容已保留。";
        };
        voiceStart.addEventListener("click", () => { try { recognition.start(); } catch {} });
        voiceStop.addEventListener("click", () => recognition.stop());
    } else if (voiceStart) {
        voiceStart.disabled = true;
        voiceStatus.textContent = "此浏览器不支持网页语音识别，请使用手机键盘自带的麦克风听写。";
    }

    function report(message, error = false) {
        status.textContent = message;
        status.classList.toggle("error", error);
    }

    polishStart?.addEventListener("click", async () => {
        if (!body.value.trim()) { polishStatus.textContent = "请先输入一些文字。"; return; }
        polishStart.disabled = true;
        polishStatus.textContent = "AI 正在整理，请稍候……";
        try {
            const response = await fetch("/api/polish", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ body: body.value }) });
            const result = await response.json();
            if (!response.ok) throw new Error(result.message || "AI 暂时不可用。");
            polishText.textContent = result.text;
            polishPreview.hidden = false;
            polishStatus.textContent = "结果已准备好，请确认后再采用。";
        } catch (error) { polishStatus.textContent = error.message; }
        finally { polishStart.disabled = false; }
    });
    polishApply?.addEventListener("click", () => { body.value = polishText.textContent; body.dispatchEvent(new Event("input", { bubbles: true })); polishPreview.hidden = true; polishStatus.textContent = "已采用整理结果，仍需点击“保存”。"; });
    polishDismiss?.addEventListener("click", () => { polishPreview.hidden = true; polishStatus.textContent = "已保留原文。"; });

    function schedule() {
        clearTimeout(timer);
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
            report("有未保存的修改，请点“保存”。");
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


