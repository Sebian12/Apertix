// Apertix shared UI: navigation, active links, support modal.

(function () {
    "use strict";

    const DOWNLOAD_URL =
        "https://github.com/Sebian12/SnapPress/releases/download/v1.13.1/SnapPress.exe";

    // ---------------------------------------------------------------- nav
    const toggle = document.getElementById("nav-toggle");
    const nav = document.getElementById("main-nav");

    if (toggle && nav) {
        const setOpen = (open) => {
            nav.classList.toggle("is-open", open);
            toggle.setAttribute("aria-expanded", String(open));
            toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
            document.body.classList.toggle("nav-open", open);
        };

        toggle.addEventListener("click", () => setOpen(!nav.classList.contains("is-open")));

        nav.addEventListener("click", (event) => {
            if (event.target.closest("a")) setOpen(false);
        });

        document.addEventListener("keydown", (event) => {
            if (event.key === "Escape") setOpen(false);
        });

        window.addEventListener("resize", () => {
            if (window.innerWidth > 900) setOpen(false);
        });
    }

    // Mark the current page in the navigation.
    const current = (window.location.pathname.split("/").pop() || "index.html").toLowerCase();

    document.querySelectorAll(".main-nav .nav-link").forEach((link) => {
        const file = (link.getAttribute("href") || "").split("#")[0].split("?")[0].split("/").pop();
        if (file && file.toLowerCase() === current) {
            link.classList.add("is-active");
            link.setAttribute("aria-current", "page");
        }
    });

    // -------------------------------------------------------------- modal
    const modal = document.getElementById("download-modal");

    if (modal) {
        const closeBtn = document.getElementById("close-modal");
        const continueBtn = document.getElementById("continue-download");
        let lastFocused = null;

        const openModal = () => {
            lastFocused = document.activeElement;
            modal.hidden = false;
            document.body.classList.add("modal-open");
            if (closeBtn) closeBtn.focus();
        };

        const closeModal = () => {
            modal.hidden = true;
            document.body.classList.remove("modal-open");
            if (lastFocused && typeof lastFocused.focus === "function") lastFocused.focus();
        };

        document.querySelectorAll("[data-download]").forEach((trigger) => {
            trigger.addEventListener("click", (event) => {
                event.preventDefault();
                openModal();
            });
        });

        if (closeBtn) closeBtn.addEventListener("click", closeModal);

        modal.addEventListener("click", (event) => {
            if (event.target === modal) closeModal();
        });

        document.addEventListener("keydown", (event) => {
            if (event.key === "Escape" && !modal.hidden) closeModal();
        });

        if (continueBtn) {
            continueBtn.addEventListener("click", () => {
                window.location.href = DOWNLOAD_URL;
            });
        }
    }
})();
