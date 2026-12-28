// Runs with the replay tests and their frozen engine calendar.
export function testPanels({
  test,
  assert,
  json,
  read,
  api,
  base,
  playbackCalendar,
  spec,
  replay,
  create,
  setup,
  datedReading,
  gunzipSync,
}) {
  const factory = Function(
    "spec",
    "sessions",
    "positive",
    [
      "worker/model",
      "worker/curve-rules",
      "worker/slope-rules",
      "app/time-machine",
    ]
      .map((k) => read(k + ".js", "utf8"))
      .join("\n") + "\nreturn createObservationalArchive",
  )(spec, playbackCalendar, (n) => Number.isFinite(n) && n > 0);
  const columns = json("seed/time-machine.json");
  const at = factory(
    columns,
    base.captured,
    replay,
  ).getObservationalPanelsAtDate;
  const fixed = (n, places) => Number(n.toFixed(places));
  test("Replay all four panels at the published Dec 24 close and respect the frozen Core cross-read", () => {
    const p = at("2026-12-24"),
      { tile6: g, tile7: t, tile8: c, tile9: s } = p;
    assert.equal(p.month_end_date, "2026-11-30");
    assert.deepEqual(
      [
        g.live_quad,
        g.month_end_quad,
        fixed(g.xli_xlu_63d_pct, 2),
        fixed(g.uup_dist_ma126_pct, 2),
      ],
      ["Q4", "Q4", -10.42, 5.33],
    );
    assert.deepEqual(
      [t.corr_spy_ief_63d, t.corr_spy_gld_63d, t.corr_ief_gld_63d].map((n) =>
        fixed(n, 3),
      ),
      [-0.41, 0.491, 0.032],
    );
    assert.equal(t.state, "BOND_HEDGE");
    assert.equal(t.live_state, "BOND_INVERSE");
    assert.deepEqual(
      [
        c.state,
        fixed(c.vix_ratio, 2),
        fixed(c.delta_5d, 2),
        c.core_lights,
        c.cross_read_key,
      ],
      ["CALM_CONTANGO", 0.79, -0.13, 1, "SLOW_GRIND"],
    );
    assert.deepEqual(
      [s.quadrant, s.T10Y2Y.value, s.dc, s.TNX.value, s.dr, s.T10Y3M.value],
      ["BULL_FLATTENER", 0.19, -0.17, 5.032, -0.152, 0.58],
    );
    assert.deepEqual(s.tail, json("seed/slope.json").reading.tail);
    assert.deepEqual(
      c.trailing_30d,
      json("seed/curve.json").vix_curve_radar.trailing_30d,
    );
    assert.deepEqual(
      g.last_12_month_ends,
      json("seed/growth-dollar.json").growth_dollar_quad.last_12_month_ends,
    );
    assert.deepEqual(
      t.last_12_month_ends.map((h) => h.state),
      json("seed/triangle.json").corr_triangle.last_12_month_ends.map(
        (h) => h.state,
      ),
    );
    // See slope.test.mjs for the separate hypothetical 0.27% baseline.
    const q = at("2026-12-18").tile9;
    assert.deepEqual(
      [
        q.baseline.session,
        q.baseline.T10Y2Y.value,
        q.quadrant,
        q.T10Y2Y.value,
        q.dc,
        q.TNX.value,
        q.dr,
        q.T10Y3M.value,
      ],
      ["2026-09-21", 0.2, "BEAR_FLATTENER", 0.17, -0.03, 4.979, 0.016, 0.56],
    );
  });
  test("Session boundaries, inception gates, warm-ups and crisis regimes", () => {
    assert.equal(at("2005-01-03").tile9.tail.length, 63);
    assert.equal(at("2005-02-18").tile7.available, false);
    assert.equal(at("2005-02-22").tile7.available, true);
    assert.equal(at("2007-08-27").tile6.available, false);
    assert.equal(at("2007-08-28").tile6.available, true);
    assert.equal(at("2007-12-03").tile8.available, false);
    assert.equal(at("2007-12-04").tile8.trailing_30d.length, 1);
    assert.equal(at("2007-12-10").tile8.delta_5d, null);
    assert(Number.isFinite(at("2007-12-11").tile8.delta_5d));
    const early = at("2006-06-30");
    assert.deepEqual(
      [early.tile6, early.tile7, early.tile8, early.tile9].map(
        (t) => t.available,
      ),
      [false, true, false, true],
    );
    assert.equal(early.month_end_date, early.as_of_date);
    assert.deepEqual(at("2006-07-02"), early);
    assert.equal(at("2008-10-15").tile8.state, "PANIC_BACKWARDATION");
    const march = at("2020-03-23");
    assert.equal(march.tile8.state, "PANIC_BACKWARDATION");
    assert.deepEqual(
      [
        march.tile7.corr_spy_ief_63d,
        march.tile7.corr_spy_gld_63d,
        march.tile7.corr_ief_gld_63d,
      ],
      [-0.5699, -0.0066, 0.2695],
    );
    assert(at("2022-06-30").tile7.corr_spy_ief_63d > 0);
    assert(at("2022-06-30").tile9.dr > 0);
    assert.equal(at("2026-11-29").month_end_date, "2026-10-30");
    assert.equal(at("2026-11-30").month_end_date, "2026-11-30");
    assert.equal(at("2026-03-23").tile8.cross_read_key, "FAST_CRASH");
  });
  test("All snapshot fields, dates, histories and states stay causal with a poisoned suffix", () => {
    const d = "2020-03-23",
      data = structuredClone(columns),
      i = data.dates.indexOf(d);
    for (const k of ["growth", "triangle", "curve", "slope"])
      data[k].fill([999999], i + 1);
    const result = factory(
      data,
      base.captured,
      replay,
    ).getObservationalPanelsAtDate(d);
    assert.equal(JSON.stringify(result), JSON.stringify(at(d)));
    for (const key of ["tile6", "tile7"]) {
      const h = result[key].last_12_month_ends;
      assert.equal(h.length, 12);
      assert.equal(h.at(-1).month, "2020-02");
    }
    for (const h of [result.tile8.trailing_30d, result.tile9.tail])
      assert(h.every((p) => p.date <= d));
    data.curve[i][1] = 0;
    const missing = factory(
      data,
      base.captured,
      replay,
    ).getObservationalPanelsAtDate(d);
    assert.equal(missing.tile8.available, false);
    assert.deepEqual(missing.tile9, result.tile9);
  });
  test("Scheduled archive appends date-matched observation columns only and keeps ledger hashes", async () => {
    const { env } = setup(),
      d = "2026-12-28",
      before = await api.verifyLedger(env.DB);
    const feeds = [
      json("seed/growth-dollar.json"),
      json("seed/triangle.json"),
      json("seed/curve.json"),
      { yield_curve: json("seed/slope.json").reading },
    ];
    const names = ["growth", "triangle", "curve", "slope"];
    const frozen = api.packObservations("2026-12-24", feeds);
    for (const k of names)
      assert.deepEqual(
        frozen[k]?.slice(0, columns[k].at(-1).length),
        columns[k].at(-1),
      );
    assert.deepEqual(Object.values(api.packObservations(d, feeds)), [
      null,
      null,
      null,
      null,
    ]);
    feeds[1].corr_triangle.as_of_live = d;
    feeds[2].vix_curve_radar.as_of_live = d;
    const packed = api.packObservations(d, feeds);
    await api.publishReplay(env.DB, datedReading(d), 4, 8, null, packed);
    const raw = JSON.parse(
      gunzipSync((await api.archivedFile(env.DB)).archive),
    );
    const result = factory(
      structuredClone(columns),
      raw.captured,
      create(raw),
    ).getObservationalPanelsAtDate(d);
    assert.deepEqual(
      [result.tile6, result.tile7, result.tile8, result.tile9].map(
        (p) => p.available,
      ),
      [false, true, true, false],
    );
    assert.equal(result.tile8.trailing_30d.at(-1).date, d);
    assert.deepEqual(await api.verifyLedger(env.DB), before);
  });
}
