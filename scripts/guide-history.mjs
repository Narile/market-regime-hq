// Guide's weather history. Reads the regime HQ already stored for every
// session, the number of month-end checks passing, and what stocks did next.
// Nothing is modeled, estimated or filled in. A period without a full window
// has no result for it.
export const horizons = [21, 63, 126, 252];
// HQ's separated-episode rule, as in scripts/benchmark7.mjs: a period is new
// when at least 21 sessions have passed since the last session in that state.
export const APART = 21;

export function guideHistory(rows, stress) {
  const days = rows.map((r) => r.day), state = rows.map((r) => r.inputs.core_lights);
  if (days.length !== stress.dates.length || days.some((d, i) => d !== stress.dates[i])) throw Error("Guide history: dates differ");
  if (state.some((x) => ![0, 1, 2].includes(x))) throw Error("Guide history: unknown regime");
  // SPY with dividends, from the stress study's daily returns.
  const level = [1];
  for (let i = 1; i < days.length; i++) {
    if (!Number.isFinite(stress.spy[i]) || stress.spy[i] <= -1) throw Error("Guide history: return missing on " + days[i]);
    level.push(level[i - 1] * (1 + stress.spy[i]));
  }
  const after = (i, n) => (i + n < days.length ? level[i + n] / level[i] - 1 : null);
  const round = (x) => (x === null ? null : Math.sign(x) * Math.max(x ? 0.01 : 0, Math.round(Math.abs(x) * 1e4) / 100));
  const past = [[], [], []], runs = [];
  for (let i = 0; i < days.length; i++) {
    const list = past[state[i]], open = list.at(-1);
    if (state[i] !== state[i - 1]) runs.push([days[i], state[i]]);
    if (open && i - open.end < APART) { open.end = i; open.count++; }
    else list.push({ start: i, end: i, count: 1 });
  }
  return {
    from: days[0], through: days.at(-1), runs,
    // First day, last day, days in that state, percent change after each window.
    past: past.map((list) => list.map((x) => [days[x.start], days[x.end], x.count, horizons.map((n) => round(after(x.start, n)))])),
    // How often stocks were higher from any starting day, in percent.
    usual: horizons.map((n) => {
      const all = days.map((_, i) => after(i, n)).filter((x) => x !== null);
      return Math.round((all.filter((x) => x > 0).length / all.length) * 100);
    }),
  };
}
