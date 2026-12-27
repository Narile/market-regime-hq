import assert from "node:assert/strict";

// Use the locked settlement's own observation vintage for the final window.
// The start of that return is also a prior session's closing price. Keep
// that earlier end-of-window observation for its historical replay.
export function alignReplayAnchors(data, close) {
  assert.equal(data.days.at(-1), close.day);
  const day = data.days.at(-64);
  const hyg = close.diagnostics.credit.HYG;
  assert.equal(data.hyg_adj.at(-1), hyg.end_adj);
  assert.equal(close.inputs.y10, data.captured.at(-1).inputs.y10);
  assert.ok(hyg.start_adj > 0 && close.inputs.y10 > 0);
  if (data.hyg_adj.at(-64) !== hyg.start_adj) {
    (data.creditAnchors[day] ??= {}).hyg_close ??= data.hyg_adj.at(-64);
    data.hyg_adj[data.hyg_adj.length - 64] = hyg.start_adj;
  }
  data.tnx[data.tnx.length - 1] = close.inputs.y10;
}
