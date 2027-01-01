// Motion has three jobs: show what changed, show where a screen came from,
// and answer a tap. Nothing loops and nothing waits for it. Readers who ask
// for less motion get the finished screen at once.
const hqMotion = (() => {
  const calm = () => typeof matchMedia !== "function" || typeof requestAnimationFrame !== "function" ||
    matchMedia("(prefers-reduced-motion: reduce)").matches;
  const ease = (p) => 1 - (1 - p) ** 3;
  // paint(0 to 1). The last call is always exactly 1, so text ends exact.
  function tween(ms, paint, end) {
    if (calm() || document.hidden) { paint(1); end?.(); return () => {}; }
    let start, stop = false;
    const step = (t) => {
      if (stop) return;
      start ??= t;
      const p = Math.min(1, (t - start) / ms);
      paint(p === 1 ? 1 : ease(p));
      if (p < 1) requestAnimationFrame(step); else end?.();
    };
    requestAnimationFrame(step);
    return () => { stop = true; };
  }
  // Count from one reading to another. write() formats, as it does at rest.
  // find() runs on every frame, because new data can replace the element.
  const rolling = new Map();
  function roll(id, find, from, to, write, ms = 800) {
    rolling.get(id)?.stop();
    const live = { at: 0 }, show = (p) => {
      live.at = p;
      const el = find();
      if (!el) return;
      el.textContent = write(p === 1 ? to : from + (to - from) * p);
      // A half-counted number never sits beside its verdict.
      if (p < 1) el.dataset.rolling = "yes"; else delete el.dataset.rolling;
    };
    live.again = () => show(live.at);
    rolling.set(id, live);
    live.stop = tween(ms, show, () => rolling.delete(id));
    if (rolling.has(id)) live.again();
  }
  // After a redraw, before the browser paints it.
  const again = () => { for (const x of rolling.values()) x.again(); };
  const play = (el, frames, ms) => { if (el?.animate && !calm()) el.animate(frames, { duration: ms, easing: "cubic-bezier(.2,.7,.2,1)" }); };
  let turned = "";
  return {
    calm, tween, roll, again,
    // The ring fills from the old share, once per page load and share.
    sweep(ring, from, share) {
      const key = ring?.parentNode.getAttribute("viewBox") + share;
      if (!ring || turned === key || from === share) return;
      turned = key;
      const full = 2 * Math.PI * ring.r.baseVal.value, dash = (n) => (n / 100) * full + " " + (full + 1);
      play(ring, [{ strokeDasharray: dash(from) }, { strokeDasharray: dash(share) }], 800);
    },
    pop: (el) => play(el, [{ transform: "scale(.7)" }, { transform: "scale(1.18)", offset: 0.55 }, { transform: "none" }], 260),
    swap: (el) => play(el, [{ opacity: 0.15 }, { opacity: 1 }], 200),
    slide: (el, way) => play(el, [{ opacity: 0.2, transform: "translateX(" + 22 * way + "px)" }, { opacity: 1, transform: "none" }], 220),
    // Deeper pages arrive from the right, and the way back from the left.
    enter(shell, from, to) {
      if (from === undefined || from === to || calm()) return;
      const depth = (p) => (p === "today" ? 1 : p.split("/").length), tab = (p) => p.split("/")[0];
      const way = from === "today" || to === "today" || tab(from) === tab(to) ? Math.sign(depth(to) - depth(from)) : 0;
      for (const el of shell.children) this[way ? "slide" : "swap"](el, way);
    },
  };
})();
