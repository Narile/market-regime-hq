// Presentation only. No dependency on the dashboard state or its sync cycle.
(() => {
  "use strict";
  const key = "hq_ui_theme";
  const root = document.documentElement;
  const themes = ["original", "daylight", "cockpit", "private-wealth"];
  const requested = new URLSearchParams(location.search).get("theme");
  let saved;
  try {
    saved = localStorage.getItem(key);
  } catch {
    /* Private browsing may deny storage. */
  }
  root.dataset.theme =
    [requested, saved].find((value) => themes.includes(value)) || "original";

  document.addEventListener(
    "DOMContentLoaded",
    () => {
      const picker = document.getElementById("themePicker");
      const chrome = document.querySelector('meta[name="theme-color"]');
      const tint = () => {
        if (chrome)
          chrome.content = getComputedStyle(root)
            .getPropertyValue("--bg-page")
            .trim();
      };
      tint();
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

      // Cockpit's stripe follows the confirmed figure already printed on screen.
      // Never derive it from a preset, projection, context score, or feed.
      const figure = document.getElementById("sifValue");
      const hero = document.getElementById("hero");
      if (!figure || !hero) return;
      const colors = { "0%": "red", "50%": "amber", "100%": "green" };
      function paintStripe() {
        hero.dataset.stripe = colors[figure.textContent.split(" ")[0]] || "red";
      }
      new MutationObserver(paintStripe).observe(figure, { childList: true });
      paintStripe();
    },
    { once: true },
  );
})();
