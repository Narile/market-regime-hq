// Presentation only. No dependency on the dashboard state or its sync cycle.
(() => {
  "use strict";
  const key = "hq_ui_theme";
  const root = document.documentElement;
  const themes = ["original", "daylight", "ft-paper", "obsidian-gold"];
  const legacyMap = {
    cockpit: "obsidian-gold",
    "private-wealth": "ft-paper",
    "kyoto-jade": "ft-paper",
    ultraviolet: "obsidian-gold",
  };
  const resolve = (value) =>
    Object.hasOwn(legacyMap, value) ? legacyMap[value] : value;
  const requested = new URLSearchParams(location.search).get("theme");
  let saved;
  try {
    const stored = localStorage.getItem(key);
    saved = resolve(stored);
    if (saved !== stored) localStorage.setItem(key, saved);
  } catch {
    /* Private browsing may deny storage. */
  }
  root.dataset.theme =
    [resolve(requested), saved].find((value) => themes.includes(value)) ||
    "original";

  // The inline styles are available in the head, before any page content.
  const chrome = document.querySelector('meta[name="theme-color"]');
  const tint = () => {
    const color = getComputedStyle(root).getPropertyValue("--bg-page").trim();
    if (chrome && color) chrome.content = color;
  };
  tint();

  // Canonicalize legacy bookmarks without replacing an independent saved choice.
  if (requested !== resolve(requested)) {
    const url = new URL(location.href);
    url.searchParams.set("theme", root.dataset.theme);
    history.replaceState(history.state, "", url);
  }

  document.addEventListener(
    "DOMContentLoaded",
    () => {
      const picker = document.getElementById("themePicker");
      if (!picker) return;

      const toggle = document.getElementById("themeToggle");
      const menu = document.getElementById("themeMenu");
      const choices = Array.from(menu.querySelectorAll("[data-choice]"));
      function syncSelection() {
        for (const button of choices) {
          const selected = button.dataset.choice === root.dataset.theme;
          button.setAttribute("aria-checked", String(selected));
          if (selected) {
            toggle.title = "Theme: " + button.textContent.trim();
            toggle.setAttribute("aria-label", toggle.title);
          }
        }
      }
      syncSelection();

      function open() {
        menu.hidden = false;
        toggle.setAttribute("aria-expanded", "true");
        menu
          .querySelector('[aria-checked="true"]')
          .focus({ preventScroll: true });
      }
      function close(restoreFocus = false) {
        menu.hidden = true;
        toggle.setAttribute("aria-expanded", "false");
        if (restoreFocus) toggle.focus({ preventScroll: true });
      }
      toggle.addEventListener("click", () =>
        menu.hidden ? open() : close(true),
      );
      for (const button of choices) {
        button.addEventListener("click", () => {
          const value = button.dataset.choice;
          // Suppress the existing hover transitions for this style change only.
          root.setAttribute("data-switching", "");
          root.dataset.theme = value;
          document.dispatchEvent(new Event("hq-theme-change"));
          syncSelection();
          close(true);
          tint();
          root.removeAttribute("data-switching");
          try {
            localStorage.setItem(key, value);
          } catch {
            /* Keep the in-memory selection if storage is unavailable. */
          }
          // An explicit choice supersedes a bookmark without reloading the page.
          const url = new URL(location.href);
          if (url.searchParams.has("theme")) {
            url.searchParams.set("theme", value);
            history.replaceState(history.state, "", url);
          }
        });
      }
      picker.addEventListener("keydown", (event) => {
        const { key } = event;
        if (key === "Escape" && !menu.hidden) {
          event.preventDefault();
          close(true);
          return;
        }
        if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(key)) return;
        event.preventDefault();
        if (menu.hidden) return open();
        const index = choices.indexOf(document.activeElement);
        const next =
          key === "Home"
            ? 0
            : key === "End"
              ? choices.length - 1
              : (index + (key === "ArrowUp" ? -1 : 1) + choices.length) %
                choices.length;
        choices[next].focus();
      });
      document.addEventListener("pointerdown", (event) => {
        if (!menu.hidden && !picker.contains(event.target)) close();
      });
      picker.addEventListener("focusout", (event) => {
        if (
          !menu.hidden &&
          event.relatedTarget &&
          !picker.contains(event.relatedTarget)
        )
          close();
      });
    },
    { once: true },
  );
})();
