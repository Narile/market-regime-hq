// Live chart responses only. Time Machine validates its archive in replay-core.js.
function validateHistory(data, key) {
  fields(data, ["recent"], "Chart fields");
  const rows = data.recent,
    through = closingSession();
  check(
    Array.isArray(rows) && rows.length <= 1260 && Object.hasOwn(widths, key),
    "Chart size",
  );
  for (const [i, row] of rows.entries()) {
    check(Array.isArray(row) && row.length === widths[key], "Chart columns");
    const [day, value, ...rest] = row;
    check(
      indexByDay.has(day) &&
        day <= through &&
        (!i || indexByDay.get(day) === indexByDay.get(rows[i - 1][0]) + 1),
      "Chart sessions",
    );
    const values = row.slice(1);
    if (values.every((v) => v === null)) continue; // explicit missing NYSE observation
    check(
      values.every((v) => Number.isFinite(v) || (key === "T11" && v === null)),
      "Chart values",
    );
    if (key === "CORE_TREND")
      check(rest.every(positive), "Chart SPY and average");
    if (key === "T11")
      check(
        values.every((v) => v === null || positive(v)),
        "Chart volatility",
      );
    if (key === "T65")
      check(
        rest.every(positive) &&
          rest[1] < rest[2] &&
          rest[0] >= rest[1] &&
          rest[0] <= rest[2],
        "Chart yields",
      );
    if (key === "T65" || key === "EP")
      check(value >= 0 && value <= 100, "Chart percentage");
    if (["SCORE", "SCORE_EP", "C06", "CALENDAR"].includes(key))
      check(
        Number.isInteger(value) &&
          value >= 0 &&
          value <= ({ C06: 9, CALENDAR: 15 }[key] ?? 100),
        "Chart points",
      );
  }
}
