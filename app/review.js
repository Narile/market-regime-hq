// A mark contains exactly one public market reading. No portfolio data is saved.
const reviewMark = (() => {
  const store = "hq_reviewed_close_63";
  let mark = null,
    undo,
    disabled = false;
  try {
    const item = JSON.parse(localStorage.getItem(store));
    if (
      item &&
      indexByDay.has(item.day) &&
      [0, 50, 100].includes(item.share) &&
      Number.isFinite(item.trend) &&
      Number.isFinite(item.credit)
    )
      mark = item;
  } catch {
    disabled = true;
  }
  const area = document.createElement("div");
  area.id = "reviewChange";
  document.getElementById("living").append(area);
  function update(s, plain) {
    area.hidden = !plain;
    if (!plain) return;
    const risk = inDoubt(s);
    const can = s.settled && s.agree && !risk && s.share != null;
    const marked = mark && mark.day === s.day && mark.serial === s.serial;
    area.replaceChildren();
    const text = document.createElement("span");
    if (marked)
      text.textContent = "Reviewed on this device · " + briefDate(mark.day);
    else if (mark && mark.day <= s.day && !risk) {
      text.textContent =
        "Since your " +
        briefDate(mark.day, false) +
        " review, " +
        plainChange(s, mark) +
        ".";
    } else
      text.textContent = can
        ? "Review saved only on this device when you choose."
        : "Marking is available after both sources confirm the close.";
    area.append(text);
    const button = (title, action) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = title;
      b.onclick = () => {
        try {
          const next = action();
          if (next) localStorage.setItem(store, JSON.stringify(next));
          else localStorage.removeItem(store);
          mark = next;
        } catch {
          disabled = true;
        }
        update(s, plain);
        area.querySelector("button")?.focus({ preventScroll: true });
      };
      area.append(b);
    };
    if (disabled) {
      text.textContent = "Review memory unavailable on this device.";
      return;
    }
    if (can && !marked)
      button("Mark reviewed", () => {
        undo = mark;
        return {
          day: s.day,
          serial: s.serial,
          share: s.share,
          trend: s.r.trend_diff,
          credit: s.r.credit_bps,
        };
      });
    if (undo !== undefined)
      button("Undo", () => {
        const previous = undo;
        undo = undefined;
        return previous;
      });
  }
  return update;
})();
function applyExperience(s, plain) {
  sharedLabels(plain);
  if (plain) plainSurface(s, breadth?.count ?? null);
  else
    for (const id of [
      "trend",
      "credit",
      "gate",
      "audit",
      "move",
      "calendar",
      "breadth",
    ]) {
      if ($(id).title.endsWith("How this works"))
        $(id).removeAttribute("title");
    }
  reviewMark(s, plain);
}
