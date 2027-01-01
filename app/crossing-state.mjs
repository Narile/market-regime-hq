// Observations only. There is no model target, trade signal or network call here.
// The signed loan input is growth minus peak. Display its positive shortfall.
export const attentionLines = {
  trend:       ["Equity trend", 1.5, 0, "%", "market"],
  credit:      ["Credit health", 50, 0, " bps", "market"],
  bondVol:     ["Bond volatility", 8, 10, " pts", "market"],
  commodities: ["Broad commodities", 8.5, 10, "%", "rates"],
  premium:     ["Term premium change", 35, 50, " bps", "rates"],
  TOTCI:       ["Business loan growth", 2.5, 5, " pp", "cycle"],
  DRTSCILM:    ["Banks tightening", 10, 20, "%", "cycle"]
};

export function attentionLevel(key, value) {
  if (!Number.isFinite(value) || !Object.hasOwn(attentionLines, key)) return null;
  const [, near, active] = attentionLines[key];
  if (active === 0) return value < 0 ? 2 : value <= near ? 1 : 0;
  const n = key === "TOTCI" ? -value : value;
  return n >= active ? 2 : (key === "DRTSCILM" ? n > near : n >= near) ? 1 : 0;
}

// Keep the previous close as a checkpoint so a corrected edition of today
// replaces one observation, never another day of the three-close reset.
export function advanceAttention(key, day, priorDay, value, then, saved) {
  const level = attentionLevel(key, value);
  if (level === null || saved?.day > day) return saved;
  const old = saved?.day === day ? saved.before : saved?.last;
  const adjacent = !!old && old.day === priorDay;
  const prior = attentionLevel(key, then);
  const previous = adjacent ? old.level : prior;
  const high = Math.max(old?.high ?? 0, previous ?? 0);
  const calm = level ? 0 : Math.min(3, 1 + (adjacent ? old.calm : previous === 0 ? 1 : 0));
  const raised = previous != null && level > previous && level > high;
  const event = raised ? { id: [key, day, level].join("."), day, value, level, from:previous }
    : adjacent && old.level === level ? old.event : null;
  return { day, before: old || null, last: { day, level, calm, high: calm >= 3 ? 0 : Math.max(high, level), event } };
}

// A shared risk repricing can involve stocks, credit and MOVE, or MOVE,
// commodities and term premium. Co-occurrence does not establish causation.
// Weekly/quarterly releases never join a market shock simply by release date.
export function groupAttention(events) {
  const groups = [];
  for (const day of [...new Set(events.map(e=>e.day))].sort().reverse()) {
    const batch = events.filter(e=>e.day===day);
    const common = new Set();
    for (const family of [["trend","credit","bondVol"],["bondVol","commodities","premium"]])
      if (family.every(k=>batch.some(e=>e.key===k))) family.forEach(k=>common.add(k));
    if (common.size) groups.push(batch.filter(e=>common.has(e.key)));
    for (const e of batch) if (!common.has(e.key)) groups.push([e]);
  }
  return groups;
}
