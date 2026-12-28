import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { api, initial, sessions, spec, ts } from "./helpers.mjs";

const { effectiveCloseText, settlingClose, displayWarning, readerText } =
  Function(
    "spec",
    "sessions",
    readFileSync("worker/model.js", "utf8") +
      "\n" +
      readFileSync("app/clarity.js", "utf8") +
      "\nreturn {effectiveCloseText,settlingClose,displayWarning,readerText}",
  )(spec, sessions);
const sample = (lastLocked) => ({
  ...initial,
  lastLocked,
  decisions: api.startingDecisions(),
  issues: [],
});
const clock = (source, time, scenario = null) => {
  const v = api.viewOf(source, "base_me", time, scenario);
  return { v, waiting: settlingClose(v, source, time, scenario) };
};

test("December projection, pending order and activation follow NYSE closes across New Year", () => {
  const source = sample("2026-12-30");
  const before = ts("2026-12-31T20:59:59Z");
  const reading = clock(source, before).v;
  assert.equal(
    effectiveCloseText(reading, before, null),
    "Effective Mon, Jan 4 close (4:00 PM ET)",
  );
  assert.equal(
    effectiveCloseText(reading, before, {}),
    "Illustration Only · Not Active",
  );
  assert.equal(
    effectiveCloseText({ ...reading, mode: "extra_patient_me" }, before, null),
    "Shadow Benchmark · Informational Only",
  );
  assert.equal(
    effectiveCloseText(
      { ...reading, result: { projected_share_pct: 0 } },
      before,
      null,
    ),
    "Effective Mon, Jan 4 close (4:00 PM ET)",
  );
  const at = api.fillTime("2026-12-31");
  assert.equal(at, ts("2027-01-04T21:00:00Z"));
  source.lastLocked = "2026-12-31";
  source.decisions.base_me.pending = {
    day: "2026-12-31",
    share: 50,
    at,
    lockedAt: "2026-12-31T21:15:00Z",
  };
  const order = clock(source, at - 1).v;
  assert.equal(order.decision.share_in_force_pct, 0);
  assert.match(
    effectiveCloseText(order, at - 1, null),
    /Effective Mon, Jan 4 close \(4:00 PM ET\)/,
  );
  const active = clock(source, at).v;
  assert.equal(active.decision.share_in_force_pct, 50);
  assert.equal(
    effectiveCloseText(active, at, null),
    "Model Target Effective (Assumes Execution)",
  );
});

test("Only a routine lock delay uses the 16:00–16:30 ET message, in winter and summer", () => {
  for (const [prior, iso] of [
    ["2026-12-30", "2026-12-31T21:00:00Z"],
    ["2026-06-29", "2026-06-30T20:00:00Z"],
  ]) {
    const source = sample(prior),
      at = ts(iso);
    if (prior === "2026-06-29")
      source.decisions.base_me = {
        share_in_force_pct: 0,
        decision_date_et: "2026-05-29",
        next_decision_date_et: "2026-06-30",
      };
    assert.equal(clock(source, at - 1).waiting, false);
    for (const t of [at, at + 899, at + 900, at + 1799]) {
      const { v, waiting } = clock(source, t);
      assert.equal(waiting, true);
      assert.match(v.warnings[0], /^STALE/);
      assert.equal(
        displayWarning(v.warnings[0], waiting),
        "Awaiting Market Close Lock — Hold Current Allocation",
      );
      assert(v.health.locksSuspended);
      assert.equal(v.decision.share_in_force_pct, 0);
      assert.equal(effectiveCloseText(v, t, null), "Hold prior allocation");
    }
    const expired = clock(source, at + 1800);
    assert.equal(expired.waiting, false);
    assert.match(
      displayWarning(expired.v.warnings[0], expired.waiting),
      /^STALE/,
    );
    assert.equal(
      clock({ ...source, lastLocked: iso.slice(0, 10) }, at + 910).waiting,
      false,
    );
  }
});

test("Stale simulations, outages, older gaps, holds and invalid decisions are never masked", () => {
  const now = ts("2026-12-31T21:05:00Z"),
    source = sample("2026-12-30");
  for (const overrides of [
    { offline: true },
    { suspended: true },
    { issues: ["SPY missing"] },
    { hold: { message: "Check quotes" } },
    { lastLocked: "2026-12-29" },
    { lastLocked: null },
  ])
    assert.equal(clock({ ...source, ...overrides }, now).waiting, false);
  assert.equal(clock(source, now, { stale: true }).waiting, false);
  assert.equal(
    clock(sample("2026-12-23"), ts("2026-12-24T18:01:00Z")).waiting,
    false,
  );
  assert.equal(
    clock(sample("2026-12-23"), ts("2026-12-24T21:10:00Z")).waiting,
    false,
  );
  assert.equal(
    clock(sample("2026-12-24"), ts("2026-12-26T21:10:00Z")).waiting,
    false,
  );
  const invalid = sample("2026-12-30");
  invalid.decisions.base_me.share_in_force_pct = NaN;
  assert(clock(invalid, now).v.health.withdraw);
  assert.equal(clock(invalid, now).waiting, false);
  assert.equal(
    displayWarning("DATA QUARANTINED — INVALID PAYLOAD · C06 XLK date", true),
    "DATA QUARANTINED — INVALID PAYLOAD · Sector Breadth Washout XLK date",
  );
  assert.equal(
    readerText("ACTIVE (63d) · NEUTRALIZED BY T65"),
    "ACTIVE (63d) · NEUTRALIZED BY RATES",
  );
});

test("Allocation bar and posture follow the confirmed decision through a pending change and withdrawal", () => {
  const nodes = new Map();
  const element = (id) => {
    if (!nodes.has(id))
      nodes.set(id, {
        style: {
          setProperty(name, value) {
            this[name] = value;
          },
        },
      });
    return nodes.get(id);
  };
  const render = Function(
    "spec",
    "sessions",
    "$",
    "sim",
    "now",
    readFileSync("worker/model.js", "utf8") +
      "\n" +
      readFileSync("app/clarity.js", "utf8") +
      "\nreturn renderAllocation;",
  )(spec, sessions, element, null, () => ts("2026-12-31T22:00Z"));
  const view = clock(sample("2026-12-30"), ts("2026-12-31T19:00Z")).v;
  view.decision.pending = {
    day: "2026-12-31",
    at: api.fillTime("2026-12-31"),
    share: 50,
  };
  for (const [share, posture, color] of [
    [0, "OUT OF MARKET", "red"],
    [50, "HALF INVESTED", "amber"],
    [100, "FULLY INVESTED", "green"],
  ]) {
    view.decision.share_in_force_pct = share;
    render(view);
    assert.equal(element("sifValue").textContent, share + "%");
    assert.equal(element("cashLabel").textContent, 100 - share + "%");
    assert.equal(element("posture").textContent, posture);
    assert.equal(element("posture").className, "pill " + color);
    assert.equal(
      element("allocationBar").style["--confirmed-equity"],
      share + "%",
    );
    assert.equal(element("projectedPct").textContent, "50%");
    assert.equal(element("projectedCash").textContent, "50%");
  }
  view.health.withdraw = true;
  view.decision.share_in_force_pct = null;
  render(view);
  for (const id of ["allocationBar", "posture", "allocationSplit"])
    assert(element(id).hidden);
  assert.equal(element("sifValue").textContent, "");
  assert.equal(element("cashLabel").textContent, "");
  assert.equal(
    readerText("0% Equity / 100% FDRXX (Fidelity Government Cash Reserves)"),
    "0% Equity / 100% Short-Term Treasury Bills",
  );
});
