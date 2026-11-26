// SnapPress Web demo: local-only image compression with a weekly usage limit.
// Files are decoded and re-encoded entirely inside this tab. Nothing is uploaded,
// and the page CSP blocks network requests (connect-src 'none').

(function () {
    "use strict";

    const MAX_BATCH = 10;
    const WEEKLY_LIMIT = 10;
    const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
    const STORAGE_KEY = "apertix.snapweb.quota";
    const COOKIE_KEY = "apertix_snapweb";
    const MAX_FILE_BYTES = 20 * 1024 * 1024;
    const MAX_PIXELS = 50 * 1000 * 1000;
    const MAX_DIMENSION = 8192;

    // SVG is deliberately excluded: it can reference external resources and is
    // not something this compressor needs to handle.
    const ALLOWED_TYPES = new Set([
        "image/jpeg",
        "image/png",
        "image/webp",
        "image/avif",
        "image/gif",
    ]);

    const OUTPUT_EXTENSIONS = {
        "image/webp": "webp",
        "image/jpeg": "jpg",
        "image/png": "png",
        "image/avif": "avif",
    };

    const dropzone = document.getElementById("dropzone");
    const input = document.getElementById("fileInput");
    if (!dropzone || !input) return;

    const qualityInput = document.getElementById("quality");
    const qualityValue = document.getElementById("qualityValue");
    const formatSelect = document.getElementById("format");
    const results = document.getElementById("results");
    const totals = document.getElementById("totals");
    const downloadAll = document.getElementById("downloadAll");
    const clearAll = document.getElementById("clearAll");
    const quotaWrap = document.getElementById("quotaWrap");
    const quotaText = document.getElementById("quotaText");
    const quotaBar = document.getElementById("quotaBar");
    const quotaReset = document.getElementById("quotaReset");

    const items = [];
    const liveUrls = new Set();
    let busy = false;

    const rememberUrl = (url) => {
        liveUrls.add(url);
        return url;
    };

    const releaseUrls = () => {
        liveUrls.forEach((url) => URL.revokeObjectURL(url));
        liveUrls.clear();
    };

    // ------------------------------------------------------------ quota
    const quota = (function () {
        const readLocal = () => {
            try {
                return JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "null");
            } catch (error) {
                return null;
            }
        };

        const readCookie = () => {
            const match = document.cookie.match(/(?:^|;\s*)apertix_snapweb=([^;]*)/);
            if (!match) return [];
            return decodeURIComponent(match[1])
                .split(",")
                .map(Number)
                .filter((time) => Number.isFinite(time) && time > 0);
        };

        const makeId = () => {
            if (window.crypto && typeof window.crypto.randomUUID === "function") {
                return window.crypto.randomUUID();
            }
            return "apertix-" + Math.random().toString(36).slice(2) + Date.now().toString(36);
        };

        const secureFlag = window.location.protocol === "https:" ? "; Secure" : "";
        let identity = "";
        let uses = [];

        const save = () => {
            try {
                window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ uid: identity, uses }));
            } catch (error) {
                /* storage can be blocked; the cookie still carries the usage */
            }
            document.cookie =
                COOKIE_KEY +
                "=" +
                encodeURIComponent(uses.join(",")) +
                "; path=/; max-age=" +
                60 * 60 * 24 * 400 +
                "; SameSite=Lax" +
                secureFlag;
        };

        const load = () => {
            const stored = readLocal();
            const now = Date.now();
            const merged = new Set();

            const add = (list) => {
                if (!Array.isArray(list)) return;
                list.forEach((time) => {
                    const value = Number(time);
                    if (Number.isFinite(value) && value <= now && now - value < WEEK_MS) {
                        merged.add(value);
                    }
                });
            };

            add(stored && stored.uses);
            add(readCookie());

            identity = (stored && stored.uid) || makeId();
            uses = Array.from(merged).sort((a, b) => a - b);
            save();
        };

        return {
            load,
            left() {
                return Math.max(0, WEEKLY_LIMIT - uses.length);
            },
            use() {
                uses.push(Date.now());
                uses.sort((a, b) => a - b);
                save();
            },
            nextReset() {
                return uses.length ? uses[0] + WEEK_MS : Date.now();
            },
        };
    })();

    const daysUntil = (timestamp) => {
        const days = Math.max(1, Math.ceil((timestamp - Date.now()) / (24 * 60 * 60 * 1000)));
        return days + (days === 1 ? " day" : " days");
    };

    function renderQuota() {
        const left = quota.left();
        const locked = left === 0;

        if (quotaText) quotaText.textContent = left + " of " + WEEKLY_LIMIT + " images left this week";
        if (quotaBar) quotaBar.style.width = Math.round((left / WEEKLY_LIMIT) * 100) + "%";
        if (quotaReset) {
            quotaReset.textContent = locked
                ? "Next image unlocks in " + daysUntil(quota.nextReset())
                : "Rolling 7-day limit";
        }
        if (quotaWrap) quotaWrap.classList.toggle("is-empty", locked);

        dropzone.classList.toggle("is-locked", locked);
        input.disabled = locked;
    }

    // ------------------------------------------------------------- demo
    const formatSize = (bytes) => {
        if (bytes < 1024) return bytes + " B";
        if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(bytes < 10240 ? 1 : 0) + " KB";
        return (bytes / (1024 * 1024)).toFixed(2) + " MB";
    };

    const sanitizeName = (name) => {
        const cleaned = String(name)
            .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-")
            .replace(/^\.+/, "")
            .trim()
            .slice(0, 80);
        return cleaned || "image";
    };

    const baseName = (name) => {
        const dot = name.lastIndexOf(".");
        return dot > 0 ? name.slice(0, dot) : name;
    };

    const percentLabel = (original, compressed) => {
        if (!original) return "0%";
        const saved = Math.round((1 - compressed / original) * 100);
        if (saved > 0) return "−" + saved + "%";
        if (saved < 0) return "+" + Math.abs(saved) + "%";
        return "0%";
    };

    function updateSummary(compressing) {
        const original = items.reduce((sum, item) => sum + item.originalSize, 0);
        const compressed = items.reduce((sum, item) => sum + item.size, 0);

        if (!items.length) {
            totals.textContent = compressing ? "Compressing…" : "Nothing compressed yet";
        } else if (compressing) {
            totals.textContent = "Compressing… " + items.length + " done";
        } else {
            totals.textContent = formatSize(original) + " → " + formatSize(compressed) + " · " + percentLabel(original, compressed);
        }

        downloadAll.disabled = items.length === 0;
    }

    function renderItem(item) {
        const row = document.createElement("div");
        row.className = "result";

        const thumb = document.createElement("img");
        thumb.src = item.url;
        thumb.alt = "";

        const info = document.createElement("div");
        const name = document.createElement("div");
        name.className = "result-name";
        name.textContent = item.name;

        const meta = document.createElement("div");
        meta.className = "result-meta";
        meta.appendChild(
            document.createTextNode(formatSize(item.originalSize) + " → " + formatSize(item.size) + " · ")
        );

        const label = percentLabel(item.originalSize, item.size);
        const saving = document.createElement("span");
        saving.className = label.charAt(0) === "−" ? "save" : "";
        saving.textContent = label;
        meta.appendChild(saving);

        info.append(name, meta);

        const actions = document.createElement("div");
        actions.className = "result-actions";
        const link = document.createElement("a");
        link.href = item.url;
        link.download = item.name;
        link.textContent = "Download";
        actions.appendChild(link);

        row.append(thumb, info, actions);
        return row;
    }

    async function compress(file) {
        let bitmap;
        try {
            bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
        } catch (error) {
            bitmap = await createImageBitmap(file);
        }

        try {
            const pixels = bitmap.width * bitmap.height;
            if (!pixels) throw new Error("empty-image");
            if (pixels > MAX_PIXELS) throw new Error("too-many-pixels");

            const scale = Math.min(1, MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
            const width = Math.max(1, Math.round(bitmap.width * scale));
            const height = Math.max(1, Math.round(bitmap.height * scale));

            const canvas = document.createElement("canvas");
            canvas.width = width;
            canvas.height = height;

            const ctx = canvas.getContext("2d");
            if (!ctx) throw new Error("no-context");

            const mime = formatSelect.value;
            if (mime === "image/jpeg") {
                ctx.fillStyle = "#ffffff";
                ctx.fillRect(0, 0, width, height);
            }
            ctx.drawImage(bitmap, 0, 0, width, height);

            const quality = Number(qualityInput.value) / 100;
            const blob = await new Promise((resolve) => canvas.toBlob(resolve, mime, quality));
            if (!blob) throw new Error("encode-failed");

            return blob;
        } finally {
            if (bitmap && typeof bitmap.close === "function") bitmap.close();
        }
    }

    function describeError(error) {
        if (error && error.message === "too-many-pixels") {
            return "is too large (limit is 50 megapixels)";
        }
        return "could not be processed";
    }

    async function handleFiles(fileList) {
        if (busy) {
            totals.textContent = "Please wait for the current batch to finish.";
            return;
        }

        if (quota.left() === 0) {
            renderQuota();
            totals.textContent =
                "Weekly demo limit reached. Next image unlocks in " + daysUntil(quota.nextReset()) + ".";
            return;
        }

        const candidates = Array.from(fileList);
        const accepted = candidates.filter(
            (file) => ALLOWED_TYPES.has(file.type) && file.size > 0 && file.size <= MAX_FILE_BYTES
        );
        const skipped = candidates.length - accepted.length;

        let files = accepted.slice(0, MAX_BATCH);
        if (!files.length) {
            totals.textContent = skipped
                ? "No supported images selected. Use JPG, PNG, WebP, AVIF or GIF up to 20 MB."
                : "No images selected.";
            return;
        }

        busy = true;
        updateSummary(true);

        let processed = 0;
        let failed = 0;
        let firstError = "";

        for (const file of files) {
            if (quota.left() === 0) break;

            try {
                const blob = await compress(file);
                const type = OUTPUT_EXTENSIONS[blob.type] ? blob.type : "image/png";
                const extension = OUTPUT_EXTENSIONS[type] || "png";
                const url = rememberUrl(URL.createObjectURL(blob));
                const item = {
                    name: sanitizeName(baseName(file.name)) + "." + extension,
                    size: blob.size,
                    originalSize: file.size,
                    url: url,
                };

                items.push(item);
                results.prepend(renderItem(item));
                quota.use();
                renderQuota();
                processed += 1;
            } catch (error) {
                failed += 1;
                if (!firstError) firstError = "\u201c" + sanitizeName(file.name) + "\u201d " + describeError(error);
            }
        }

        busy = false;
        updateSummary(false);

        if (firstError) {
            totals.textContent = "One image " + firstError + "." + (failed > 1 ? " " + failed + " files were skipped." : "");
        } else if (processed < files.length) {
            totals.textContent =
                "Weekly demo limit reached — " + processed +
                (processed === 1 ? " image" : " images") + " compressed. Next slot unlocks in " +
                daysUntil(quota.nextReset()) + ".";
        } else if (skipped) {
            totals.textContent =
                processed + (processed === 1 ? " image" : " images") + " compressed. " + skipped +
                " file" + (skipped === 1 ? " was" : "s were") + " skipped (unsupported type or over 20 MB).";
        }
    }

    qualityInput.addEventListener("input", () => {
        qualityValue.textContent = qualityInput.value + "%";
    });

    input.addEventListener("change", () => {
        handleFiles(input.files);
        input.value = "";
    });

    ["dragenter", "dragover"].forEach((type) => {
        dropzone.addEventListener(type, (event) => {
            event.preventDefault();
            if (quota.left() > 0) dropzone.classList.add("is-dragover");
        });
    });

    ["dragleave", "dragend"].forEach((type) => {
        dropzone.addEventListener(type, () => dropzone.classList.remove("is-dragover"));
    });

    dropzone.addEventListener("drop", (event) => {
        event.preventDefault();
        dropzone.classList.remove("is-dragover");
        if (event.dataTransfer) handleFiles(event.dataTransfer.files);
    });

    downloadAll.addEventListener("click", () => {
        items.forEach((item, index) => {
            window.setTimeout(() => {
                const link = document.createElement("a");
                link.href = item.url;
                link.download = item.name;
                document.body.appendChild(link);
                link.click();
                link.remove();
            }, index * 250);
        });
    });

    clearAll.addEventListener("click", () => {
        releaseUrls();
        items.length = 0;
        results.innerHTML = "";
        updateSummary(false);
    });

    window.addEventListener("pagehide", releaseUrls);

    quota.load();
    renderQuota();
    updateSummary(false);
})();