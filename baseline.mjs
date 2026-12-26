// Enrich the pre-radar reference once at build time with the same calculation
// as a live close. No vendor history needs to ship in the browser bundle.
export function prepareBaseline(initial, history, replayRadar) {
  const series = (values) =>
    new Map(Object.entries(values).map(([day, close]) => [day, { close }]));
  const radar = replayRadar(
    initial.day,
    series(history.VIX),
    series(history.MOVE),
  );
  for (const key of ["vix", "move"]) {
    const { level, ma } = radar[key];
    if (
      level !== initial.inputs[key] ||
      !Number.isFinite(ma) ||
      Math.abs(ma - initial.inputs[key + "MA"]) > 1e-9
    )
      throw Error(
        "Radar history disagrees with the reference close for " + key,
      );
  }
  Object.assign(initial.inputs, radar.window);
  initial.diagnostics.radar.scan = radar.scan;
}
