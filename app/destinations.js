// The same landmarks are reachable from the live, archive, lab and audit documents.
(() => {
  const stamp = document.documentElement;
  const links = {
    today: ["Today", "M2 12h5l3-8 4 16 3-8h5"],
    signals: ["Signals", "M5 20v-8M12 20V4m7 16V9"],
    history: ["History", "M3 5v5h5M3 10a9 9 0 1 1 1 7M12 7v5l4 2"],
    research: [
      "Research",
      "M17.6 17.6 22 22M19 10.5a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0ZM6 13l3-3 3 2 3-4",
    ],
    more: ["More", "M4 12h.1M12 12h.1M20 12h.1"],
  };
  // The opt-in Home layout uses the same routes. Research stays under More.
  const homeLinks = {
    today: ["Home", "M3 17l6-7 4 4 8-9M15 5h6v6"],
    signals: ["Factors", links.signals[1]],
    "what-if": ["What if", "M4 7h9M19 7h1M4 17h2M12 17h8M13.500 7a2.500 2.500 0 1 0 5 0 2.500 2.500 0 1 0-5 0M6.500 17a2.500 2.500 0 1 0 5 0 2.500 2.500 0 1 0-5 0"],
    calendar: ["History", links.history[1]],
    more: links.more,
  };
  const guideLinks = {
    today: ["Today", "M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"],
    why: ["Why", "M4 7l2 2 3-4M4 16l2 2 3-4M13 7h7M13 16h7"],
    past: ["Past", "M5 20V10M12 20V4M19 20v-7"],
  };
  const nav = document.createElement("nav");
  nav.id = "destinations";
  nav.setAttribute("aria-label", "Market Regime HQ destinations");
  document.body.append(nav);
  stamp.classList.add("hq-nav");
  function mount() {
    if (!nav.isConnected || typeof location === "undefined") return;
    const role = stamp.dataset.viewMode;
    const path = location.pathname;
    const { layout } = stamp.dataset;
    const home = layout === "home", guide = layout === "guide";
    const tab = path.startsWith("/history")
      ? "history"
      : path.startsWith("/stress-test")
        ? "research"
        : path.startsWith("/files")
          ? "more"
          : (layout && stamp.dataset.page) || stamp.dataset.tab || "today";
    const current = home ? { history: "calendar", research: "more" }[tab] || tab : guide && tab === "history" ? "past" : tab;
    const q = new URLSearchParams({
      mode: role,
      theme: stamp.dataset.theme || "original",
    });
    keepTodayView(q);
    let date;
    try {
      date = JSON.parse(
        sessionStorage.getItem("hq-route-" + role + "-history"),
      );
    } catch {}
    if (/^\d{4}-\d{2}-\d{2}$/.test(date?.day)) q.set("date", date.day);
    if (date?.comparison && role === "quant") q.set("model", "low-turnover");
    const html = Object.entries(home ? homeLinks : guide ? guideLinks : links)
      .filter(([id]) => id !== "research" || role === "quant")
      .map(([id, [name, d]]) => {
        const href = id === "history" ? "/history?" + q : hqHome() + "#" + id;
        return (
          '<a data-page="' +
          id +
          '" href="' +
          href +
          '" ' +
          (id === current ? 'aria-current="page"' : "") +
          '><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' +
          (id === "more" ? 3.5 : 1.8) +
          '" stroke-linecap="round" stroke-linejoin="round"><path d="' +
          d +
          '"/></svg>' +
          name + (home && id==="today" && Number(stamp.dataset.crossings)>0 ?
            '<b aria-label="'+Number(stamp.dataset.crossings)+' fresh crossings">'+Number(stamp.dataset.crossings)+'</b>' : "") +
          "</a>"
        );
      })
      .join("");
    if (html !== nav._html) {
      nav.innerHTML = html;
      nav._html = html;
    }
  }
  new MutationObserver(mount).observe(stamp, {
    attributes: true,
    attributeFilter: ["data-tab", "data-page", "data-theme", "data-view-mode", "data-layout", "data-crossings"],
  });
  mount();
  window.addEventListener("pageshow", mount);
  window.addEventListener("hq-dates", mount);
})();
