// Historical views only use data frozen in the archive, never the live endpoints.
function historical67(day, early) {
  const intel = machine.intelligence.get(day);
  const month =
    selectedPanels.tile6.as_of_month_end ??
    machine.monthDates67.findLast((d) => d <= day);
  const one = (d) => machine.intelligence.get(d);
  const small = one(day)?.inputs.iwm_spy;
  const prior = one(month)?.inputs.iwm_spy;
  const goldAt = (d) =>
    one(d)?.context67?.gold ?? machine.gold[machine.index.get(d)];
  const dollar = shownGrowth(),
    gold = goldAt(day),
    anchor = goldAt(month);
  const ref = dollar?.month_end_quad;
  const m =
    ref && Number.isFinite(anchor)
      ? { day: month, quad: goldQuad(["Q2", "Q4"].includes(ref), anchor) }
      : null;
  // Before the closing bell only the preceding UTC day is complete.
  const coin =
    day <= machine.lastSeed67
      ? visibleLiquidity(machine.coins, dateShift67(day, -1), day, day)
      : (intel?.context67?.coin ?? null);
  contextReadings = {
    small:
      !early && Number.isFinite(small)
        ? smallPanel(
            day,
            small,
            Number.isFinite(prior) ? { day: month, change: prior } : null,
          )
        : null,
    metal:
      dollar && Number.isFinite(gold)
        ? {
            ...metalPanel(day, dollar.metrics, gold, m),
            verification: growthData.verification,
          }
        : null,
    coin,
  };
}
