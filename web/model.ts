import scenarios from "./scenarios.json";
import { Platform } from "react-native";
import Constants from "expo-constants";
import fixture from "./reference.json";
import { archive, readArchive } from "./offline";
export type Mode = "base" | "extra_patient";
export type Inputs = typeof fixture.baseline.inputs;
export type Result = typeof fixture.baseline.result;
export type Instrument = keyof Result["states"];
export type Snapshot = {
  day: string;
  inputs: Inputs;
  result: Result;
  locked?: boolean;
  refreshing?: boolean;
  reference?: boolean;
  stale?: boolean;
  expires_at?: number;
  age_sessions?: number;
  oldest_day?: string;
  fault?: string;
  execution?: string;
  as_of?: string;
  state?: { last74: string; last02: string; remaining: number };
  diagnostics?: {
    credit?: {
      sessions: number;
      start: string;
      end: string;
      funds: Record<
        string,
        {
          start_adj: number;
          end_adj: number;
          distributions: Record<string, unknown>;
        }
      >;
    };
    macro: {
      first?: { levels: Record<string, [number, number]> };
      month: string;
      vintage: string;
      revised: { yoy_pct: number };
    };
    move: number;
    move_avg: number;
    vix_avg: number;
    sectors_above: string[];
    rates_min: number;
    rates_max: number;
    sources: Record<string, string>;
  };
};
export const baseline: Snapshot = fixture.baseline;
export type ChartData = {
  recent: [string, number][];
  long: [string, number][];
};
export const apiRoot =
  process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, "") ??
  (Platform.OS === "web"
    ? ""
    : "http://" +
      (Constants.expoConfig?.hostUri?.split(":")[0] ?? "localhost") +
      ":8787");
export async function api<T>(path: string, post?: object): Promise<T> {
  if (archive) return readArchive(archive, path, post) as T;
  const cancel = new AbortController();
  const timer = setTimeout(() => cancel.abort(), 12000);
  try {
    const res = await fetch(apiRoot + "/api/" + path, {
      ...(post
        ? {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(post),
          }
        : {}),
      signal: cancel.signal,
    });
    if (!res.ok)
      throw Error(
        res.status === 422 ? "Check the input ranges." : "Service unavailable",
      );
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}
export const C = {
  bg: "#070B14",
  card: "#101929",
  line: "#233047",
  ink: "#F1F5FB",
  sub: "#A3B2CA",
  green: "#10B981",
  amber: "#F59E0B",
  red: "#EF4444",
  cyan: "#38BDF8",
};
export const fmt = (n: number, d = 2) =>
  (n >= 0 ? "+" : "") + n.toFixed(d) + "%";
export const split = (n: number) => n + "% Equity / " + (100 - n) + "% Cash";
export const tone = (s: string) =>
  [
    "PASS",
    "CLEAR",
    "ACTIVE",
    "FIRED",
    "HEALTHY",
    "NORMAL",
    "STRONG",
    "ON",
    "CONTANGO",
    "OPEN",
  ].includes(s)
    ? C.green
    : [
          "VETO",
          "DANGER",
          "YIELDED",
          "FAIL",
          "BACKWARDATION",
          "STRESS",
          "WASHOUT",
          "CONTRACTION",
          "BLOCKED",
        ].includes(s)
      ? C.red
      : ["IDLE", "OFF", "NORMAL VOL", "COOLDOWN"].includes(s)
        ? C.cyan
        : C.amber;
export const presets: [string, Partial<Inputs>][] = scenarios.map(
  ([label, data], i) => [
    String(label),
    i === 0 ? baseline.inputs : (data as Partial<Inputs>),
  ],
);
export const fields: Partial<Record<keyof Inputs, string>> = {
  spy: "SPY price",
  sma: "SPY 200-DMA",
  epPct: "EP 126d (%)",
  hyg: "HYG 63d TR (%)",
  lqd: "LQD 63d TR (%)",
  t65: "10Y range (%)",
  y10: "10Y yield (%)",
  t63: "Range percentile",
  vix: "VIX",
  vix3m: "VIX3M",
  rvol: "SPY RV20 (%)",
  t02: "SPX 28d (%)",
  t44: "Payroll YoY (%)",
  sec: "Sectors above (/9)",
  t: "Days to month-end",
  rspSpyRoc: "RSP/SPY ROC (%)",
  rv20: "SPX RV20 (%)",
  rv40: "SPX RV40 (%)",
  vtExp: "T74 exposure (%)",
  cooldown: "T02 cooldown (d)",
  vmDays: "T11 day (/63)",
};
export const choices: [
  keyof Inputs,
  string[],
  (string | number | boolean)[],
][] = [
  ["t18", ["Off", "Veto"], [0, 1]],
  ["vm", ["Active", "Idle", "Danger"], ["ACTIVE", "IDLE", "DANGER"]],
  ["t62", ["Off", "On"], [0, 1]],
  ["arming", ["Off", "Arming"], [false, true]],
  ["vt", ["Idle", "Armed", "Fired"], ["IDLE", "ARMED", "FIRED"]],
];
export const names: Record<Instrument, string> = {
  CORE_TREND: "SPY trend",
  CORE_CREDIT: "Hedged credit",
  T65: "10Y yield range",
  T18: "September",
  T11: "VIX / MOVE",
  T62: "Presidential cycle",
  T63: "Range compression",
  T74: "Vol-target washout",
  T02: "28d momentum",
  T44: "Cyclical payrolls",
  curve: "VIX term structure",
  rvol: "SPY realized vol",
  breadth: "Sector breadth",
};
export function describe(k: Instrument, s: Inputs, r: Result) {
  const ep = s.mode === "extra_patient";
  const meta =
    fixture.signals.find((a) => a.id === k) ??
    fixture.signals.find((a) => a.id === "TELEMETRY_VOL_BREADTH")!;
  const vals: Record<Instrument, [string, string, string]> = {
    CORE_TREND: ep
      ? [
          s.epPct.toFixed(1) + "%",
          r.ep_days + "/126 at or above SMA · ≥20%",
          "Two equal halves confirm at T-10 and T-0.",
        ]
      : [
          fmt(r.trend_diff),
          "SPY $" + s.spy.toFixed(2) + " · SMA $" + s.sma.toFixed(2),
          "Month-end confirmation contributes 50% equity when SPY closes at or above its 200-day average.",
        ],
    CORE_CREDIT: [
      fmt(r.credit_spread),
      "HYG " + fmt(s.hyg) + " − 0.42 × LQD " + fmt(s.lqd),
      "Only dividend-adjusted 63-session returns count. A nonnegative spread adds 50% equity.",
    ],
    T65: [
      s.t65.toFixed(1) + "%",
      s.y10.toFixed(3) + "% yield · veto >80%",
      "A breakout above 80% caps the composite at 28 and switches the macro overlay to cash.",
    ],
    T18: [
      s.t18 ? "September" : "Off-window",
      "September only",
      "The calendar veto overrides a bullish core for the macro overlay.",
    ],
    T11: [
      r.states.T11 === "VETOED"
        ? "Neutralized"
        : s.vm === "ACTIVE"
          ? s.vmDays
            ? "Bull · " + s.vmDays + "/63"
            : "Bull"
          : s.vm === "DANGER"
            ? "Systemic"
            : "Neutral",
      "VIX " + s.vix.toFixed(2) + " · 252d means",
      "The historical edge depends on the rates gate. The chart shows daily triggers (+1 bull, −1 danger), before the holding window.",
    ],
    T62: [
      r.macro_veto
        ? "Overridden"
        : s.t62
          ? "Year 3"
          : s.arming
            ? "Arms Jan 1"
            : "Off-cycle",
      "Year 3 · yields to veto",
      "The presidential cycle is a structural tailwind only when the macro gate is clear.",
    ],
    T63: [
      s.t63.toFixed(1) + " pct",
      "10-year rank · carry <5%",
      "This options carry signal contributes no directional points.",
    ],
    curve: [
      s.vix.toFixed(2) + " · " + r.vix_ratio.toFixed(2) + "×",
      "VIX3M " +
        s.vix3m.toFixed(2) +
        " · " +
        (r.healed ? "healed" : "unhealed"),
      "Re-risking needs a healed curve, an active qualifier and clear macro gates.",
    ],
    rvol: [
      s.rvol.toFixed(1) + "%",
      "20d annualized · calm <22%",
      "Volatility classifies stress without changing the composite.",
    ],
    breadth: [
      s.sec + "/9 sectors",
      "RSP/SPY " + fmt(s.rspSpyRoc),
      "Participation across the nine sector ETFs and equal-weight leadership put trend strength in context.",
    ],
    T74: [
      s.vtExp.toFixed(1) + "%",
      "RV20 " + s.rv20.toFixed(1) + " · RV40 " + s.rv40.toFixed(1),
      "A rise to 30% exposure only fires after arming at 25% or lower. The chart tracks exposure.",
    ],
    T02: [
      fmt(s.t02, 1),
      "28 sessions · fires ≥16%",
      "The first threshold crossing starts a 63-session cooldown.",
    ],
    T44: [
      fmt(s.t44),
      "YoY · warning <1.12%",
      "This labor signal affects crosstalk only. Live readings use the first release. Historical context uses revised FRED data.",
    ],
  };
  const rule = meta.rules;
  return {
    value: vals[k][0],
    note: vals[k][1],
    meaning: vals[k][2],
    meta,
    formula:
      meta.formula ??
      (meta.modes
        ? ep
          ? meta.modes.extra_patient.formula
          : meta.modes.base.formula
        : k === "curve"
          ? rule!.vix_curve_healed + " · " + rule!.vix_backwardation
          : k === "breadth"
            ? rule!.sector_breadth
            : rule!.spy_rvol20),
  };
}
