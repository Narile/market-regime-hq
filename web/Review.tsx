import React, { useEffect, useState } from "react";
import { Text, View, Platform } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { C, Snapshot, api, baseline, fmt } from "./model";
import { Badge, Button, ui } from "./Dashboard";
import { Sheet } from "./Sheets";
import { archive } from "./offline";
import audit from "./volatility-audit.json";

export function expired(s: Snapshot, now = Date.now()) {
  return (
    !!s.stale ||
    (typeof s.expires_at === "number" && now >= s.expires_at * 1000)
  );
}

export function useExpiry(s: Snapshot) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!s.expires_at || expired(s)) return;
    let timer: ReturnType<typeof setTimeout>;
    function schedule() {
      const left = s.expires_at! * 1000 - Date.now();
      if (left <= 0) tick((x) => x + 1);
      else timer = setTimeout(schedule, Math.min(2147483000, left));
    }
    schedule();
    return () => clearTimeout(timer);
  }, [s.expires_at, s.stale]);
  return expired(s);
}

const names = {
  spy_trend: "SPY trend",
  credit_tr: "Credit TR",
  vix_move_t11: "VIX / MOVE",
  rates_10y_t65: "10Y rates",
  cycle_cal_t62_t18: "Cycle & calendar",
};
export function ScoreAudit({
  snap,
  simulated,
  close,
}: {
  snap: Snapshot;
  simulated: boolean;
  close: () => void;
}) {
  const r = snap.result,
    s = snap.inputs,
    d = snap.diagnostics,
    b = baseline.result;
  const comparison =
    snap.day === audit.close.day &&
    !simulated &&
    !snap.reference &&
    s.mode === "base" &&
    snap.locked;
  const matches =
    comparison &&
    s.vm === "ACTIVE" &&
    d &&
    Math.abs(d.move - audit.close.move) < 0.005 &&
    Math.abs(s.vix - audit.close.vix) < 0.005;
  const label = simulated
    ? "Simulation"
    : snap.reference
      ? "Reference"
      : archive
        ? "Saved close"
        : snap.locked
          ? "Market close"
          : "Intraday";
  const cols = Object.keys(names) as (keyof typeof names)[];
  return (
    <Sheet title="Score breakdown" close={close}>
      <View style={ui.between}>
        <Text style={ui.small}>
          {label} · {snap.day}
        </Text>
        <Badge
          color={C.cyan}
          text={s.mode === "base" ? "Base" : "Extra-Patient"}
        />
      </View>
      <View style={ui.tile}>
        <View style={ui.row}>
          <Text style={[ui.label, { flex: 1 }]}>Component</Text>
          {comparison && (
            <Text style={[ui.small, { color: C.sub }]}>Reference</Text>
          )}
          <Text
            style={[
              ui.small,
              { minWidth: 48, textAlign: "right", color: C.ink },
            ]}
          >
            {comparison ? "Close" : "Points"}
          </Text>
        </View>
        {cols.map((k) => (
          <View key={k} style={ui.row}>
            <Text style={[ui.text, { flex: 1 }]}>
              {k === "spy_trend" && s.mode === "extra_patient"
                ? "EP trend"
                : names[k]}
            </Text>
            {comparison && <Text style={ui.small}>{b.points[k]}</Text>}
            <Text
              style={[
                ui.text,
                {
                  color:
                    comparison && b.points[k] !== r.points[k] ? C.amber : C.ink,
                  minWidth: 48,
                  textAlign: "right",
                  fontWeight: "700",
                },
              ]}
            >
              {r.points[k]}
            </Text>
          </View>
        ))}
        <View
          style={[
            ui.row,
            { borderTopWidth: 1, borderColor: C.line, paddingTop: 10 },
          ]}
        >
          <Text style={[ui.text, { flex: 1, fontWeight: "700" }]}>
            {r.score_capped ? "Before cap" : "Total"}
          </Text>
          {comparison && <Text style={ui.text}>{b.score}</Text>}
          <Text
            style={[
              ui.title,
              { color: r.color, minWidth: 48, textAlign: "right" },
            ]}
          >
            {r.raw_score}
          </Text>
        </View>
        {r.score_capped && (
          <Text style={[ui.text, { color: C.red }]}>
            {r.sep_cap ? "September" : "VIX/MOVE danger"} · 34-point ceiling ·
            Final {r.score}/100
          </Text>
        )}
      </View>
      {comparison && (
        <View style={ui.tile}>
          <Text
            style={[
              ui.label,
              {
                color: cols.every((k) => b.points[k] === r.points[k])
                  ? C.green
                  : C.amber,
              },
            ]}
          >
            {cols.every((k) => b.points[k] === r.points[k])
              ? "All five components match"
              : "Component differences"}{" "}
            · {r.score} vs {b.score}
          </Text>
          <Text style={ui.text}>
            {cols
              .filter((k) => b.points[k] !== r.points[k])
              .map((k) => names[k] + " " + r.points[k] + " vs " + b.points[k])
              .join(" · ") ||
              "The independent Yahoo close and reference agree on points."}
          </Text>
          <Text style={ui.small}>
            Range position {s.t65.toFixed(2)}% vs{" "}
            {baseline.inputs.t65.toFixed(2)}% · VIX / MOVE {s.vm} day {s.vmDays}{" "}
            vs {baseline.inputs.vm} day {baseline.inputs.vmDays}.
          </Text>
          {matches && (
            <>
              <Text style={ui.label}>
                Reference entry · {audit.implied_entry.day}
              </Text>
              <Text style={ui.text}>
                VIX {audit.implied_entry.vix.toFixed(2)} ≥{" "}
                {(audit.implied_entry.vix_mean + 5).toFixed(2)} · MOVE{" "}
                {audit.implied_entry.move.toFixed(2)} &lt;{" "}
                {(audit.implied_entry.move_mean + 15).toFixed(2)}
              </Text>
              <Text style={ui.small}>
                The 756-observation rule confirms the reference entry. The
                replay began its hold earlier. New triggers during a hold do not
                restart the 63-session clock.
              </Text>
            </>
          )}
        </View>
      )}
      <Text style={ui.small}>
        Points sum to {cols.reduce((n, k) => n + r.points[k], 0)} ·{" "}
        {r.score_capped ? "34-point limit" : "No cap"} · Final {r.score}/100
      </Text>
      <Text style={ui.label}>Inputs behind the score</Text>
      <Text style={ui.text}>
        {s.mode === "base"
          ? "SPY vs. 200-day average  " + fmt(r.trend_diff, 3)
          : "At or above average  " + r.ep_days + "/126"}
        {"\n"}Adjusted credit spread {fmt(r.credit_spread, 4)}
        {"\n"}VIX / MOVE {s.vm}
        {"\n"}10Y range {s.t65.toFixed(2)}%{"\n"}Cycle {r.states.T62} ·
        September {r.states.T18}
      </Text>
      <Text style={ui.small}>
        Compression, rebounds, realized volatility and breadth provide context
        and carry no direct score weight.
      </Text>
    </Sheet>
  );
}

export function WidgetPreview({
  live,
  offline,
  close,
}: {
  live: Snapshot;
  offline: boolean;
  close: () => void;
}) {
  const [base, set] = useState<Snapshot | undefined>(
    live.inputs.mode === "base" ? live : undefined,
  );
  const [failed, fail] = useState(false),
    [wide, choose] = useState(false);
  useEffect(() => {
    let alive = true;
    if (live.inputs.mode === "base") set(live);
    else
      api<Snapshot>("snapshot?mode=base")
        .then((v) => {
          if (alive) set(v);
        })
        .catch(() => {
          if (alive) fail(true);
        });
    return () => {
      alive = false;
    };
  }, [live]);
  const stale = useExpiry(base ?? baseline);
  const r = base?.result;
  const status = archive
    ? "SAVED COPY"
    : stale
      ? "STALE FEED"
      : base?.fault
        ? "FEED HELD"
        : offline
          ? "OFFLINE"
          : r?.score_capped
            ? r.sep_cap
              ? "SEPTEMBER"
              : "DANGER"
            : r?.t65_stress_warning
              ? "STRESS >80%"
              : base?.locked
                ? "BASE · CLOSE"
                : "BASE · INTRADAY";
  const paused = stale || base?.fault || offline;
  return (
    <Sheet title="Home Screen widgets" close={close}>
      <View style={ui.row}>
        <View style={{ flex: 1 }}>
          <Button label="2 × 2" active={!wide} onPress={() => choose(false)} />
        </View>
        <View style={{ flex: 1 }}>
          <Button label="4 × 2" active={wide} onPress={() => choose(true)} />
        </View>
      </View>
      <View
        style={{
          backgroundColor: C.bg,
          borderRadius: 20,
          paddingVertical: 20,
          paddingHorizontal: 10,
          alignItems: "center",
        }}
      >
        {!base || base.reference || !r ? (
          <Text style={ui.small}>
            {failed || base?.reference
              ? "Market feed unavailable"
              : "Loading Base snapshot…"}
          </Text>
        ) : (
          <LinearGradient
            colors={["#15263d", "#0b1423"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={{
              width: wide ? "100%" : 162,
              maxWidth: 354,
              minHeight: 164,
              padding: 14,
              borderWidth: 1,
              borderRadius: 22,
              borderColor: C.line,
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
            }}
          >
            <View style={{ flex: 1, gap: 3 }}>
              <Text
                style={[
                  ui.label,
                  {
                    fontSize: 10,
                    color: paused
                      ? C.amber
                      : r.score_capped
                        ? C.red
                        : r.t65_stress_warning
                          ? C.amber
                          : C.cyan,
                  },
                ]}
              >
                {status}
              </Text>
              <Text
                style={[
                  ui.title,
                  { color: paused ? C.amber : r.color, fontSize: 35 },
                ]}
              >
                {r.score}
                <Text style={ui.small}>/100</Text>
              </Text>
              <Text style={[ui.text, { fontWeight: "700" }]}>
                {r.macro_veto && paused
                  ? "September"
                  : r.stance.split(" — ")[0]}
              </Text>
              <Text style={ui.small}>Core {r.core_count}/2</Text>
              <Text style={ui.small}>{base.day}</Text>
            </View>
            {wide && (
              <View
                style={{
                  flex: 1,
                  borderLeftWidth: 1,
                  borderColor: C.line,
                  paddingLeft: 9,
                  gap: 5,
                }}
              >
                <Text style={ui.label}>Base · Equity</Text>
                <Text style={ui.text}>Core {r.core_equity}%</Text>
                <Text style={ui.text}>Macro {r.macro_equity}%</Text>
                <Text
                  style={[
                    ui.small,
                    {
                      color: r.score_capped
                        ? C.red
                        : r.t65_stress_warning
                          ? C.amber
                          : C.green,
                    },
                  ]}
                >
                  {r.sep_cap
                    ? "September"
                    : r.score_capped
                      ? "Danger"
                      : r.t65_stress_warning
                        ? "Rate caution"
                        : "No cap"}
                </Text>
              </View>
            )}
          </LinearGradient>
        )}
      </View>
      <Text style={ui.small}>
        Preview · Uses Base market readings. Simulator edits and the
        Extra-Patient toggle do not affect Home Screen widgets.
      </Text>
      <Text style={ui.label}>Add a native widget</Text>
      <Text style={ui.text}>
        {Platform.OS === "web"
          ? "Widgets require the installed native app. Safari’s Home Screen shortcut opens the web dashboard."
          : Platform.OS === "ios"
            ? "On iOS 17 or later, touch and hold the Home Screen, choose Add Widget, search for Market Regime HQ and pick a size."
            : "Touch and hold the Home Screen, open Widgets and choose Market Regime HQ. Drag the sides to resize."}
      </Text>
      <Text style={ui.small}>
        The operating system schedules updates. Widgets show market data outside
        the app lock.
      </Text>
    </Sheet>
  );
}
