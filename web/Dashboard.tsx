import React, { useRef, useEffect } from "react";
import {
  Text,
  View,
  Pressable,
  Animated,
  StyleSheet,
  Platform,
  useWindowDimensions,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Feather } from "./Icons";
import Svg, { Path } from "react-native-svg";
import {
  C,
  describe,
  tone,
  badgeText,
  split,
  fmt,
  Instrument,
  Snapshot,
  Mode,
  names,
} from "./model";
import fixture from "./reference.json";

export const ui = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  between: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
    flexWrap: "wrap",
  },
  label: {
    color: C.sub,
    fontSize: 11,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 1.12,
  },
  text: {
    color: C.ink,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "500",
    fontVariant: ["tabular-nums"],
  },
  small: {
    color: C.sub,
    fontSize: 12,
    lineHeight: 17,
    fontVariant: ["tabular-nums"],
  },
  title: {
    color: C.ink,
    fontWeight: "700",
    fontSize: 22,
    letterSpacing: -0.65,
  },
  panel: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: C.line,
    padding: 16,
    gap: 15,
  },
  tile: {
    backgroundColor: "#0B1424",
    padding: 12,
    gap: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.line,
  },
  button: {
    maxWidth: "100%",
    paddingHorizontal: 11,
    minHeight: 44,
    minWidth: 44,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 11,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  track: {
    height: 6,
    flex: 1,
    borderRadius: 4,
    backgroundColor: "#233147",
    overflow: "hidden",
  },
  badge: {
    fontWeight: "700",
    fontSize: 10,
    letterSpacing: 0.45,
    borderRadius: 20,
    paddingHorizontal: 6,
    paddingVertical: 4,
    overflow: "hidden",
    textTransform: "uppercase",
  },
});
export function Button({
  label,
  icon,
  onPress,
  active = false,
  color = C.cyan,
  compact = false,
}: {
  label: string;
  icon?: React.ComponentProps<typeof Feather>["name"];
  onPress: () => void;
  active?: boolean;
  color?: string;
  compact?: boolean;
}) {
  const ink = active ? color : C.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      {...(label === "Base" || label === "Extra-Patient"
        ? { "aria-pressed": active }
        : {})}
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        ui.button,
        {
          backgroundColor: active ? color + "16" : "#172238",
          borderColor: active ? color + "66" : C.line,
          opacity: pressed ? 0.6 : 1,
        },
      ]}
    >
      {icon && <Feather name={icon} size={16} color={ink} />}
      {!compact && (
        <Text
          style={{ fontSize: 13, color: ink, fontWeight: "600", flexShrink: 1 }}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}
export function Badge({ text, color }: { text: string; color: string }) {
  return (
    <Text style={[ui.badge, { color, backgroundColor: color + "1A" }]}>
      {badgeText(text).replaceAll("_", " ")}
    </Text>
  );
}
export function Panel({
  children,
  tint = C.line,
  stretch = false,
  measure,
}: {
  children: React.ReactNode;
  tint?: string;
  stretch?: boolean;
  measure?: (y: number) => void;
}) {
  return (
    <LinearGradient
      colors={["#111D30", "#0E1729"]}
      onLayout={measure ? (e) => measure(e.nativeEvent.layout.y) : undefined}
      style={[
        ui.panel,
        stretch ? { flex: 1, justifyContent: "space-between" } : undefined,
        { borderColor: tint === C.line ? tint : tint + "59" },
      ]}
    >
      {children}
    </LinearGradient>
  );
}
const Arc = Animated.createAnimatedComponent(Path);
function Gauge({ snap }: { snap: Snapshot }) {
  const { result: r } = snap;
  const progress = useRef(new Animated.Value(0)).current;
  const { width } = useWindowDimensions();
  const radius = width < 365 ? 102 : width < 500 ? 130 : 168;
  useEffect(() => {
    const animation = Animated.timing(progress, {
      toValue: r.score,
      duration: 540,
      useNativeDriver: false,
    });
    animation.start();
    return () => animation.stop();
  }, [r.score]);
  return (
    <View style={[ui.row, { gap: width < 365 ? 6 : 14 }]}>
      <View
        style={{ width: radius, alignItems: "center" }}
        accessibilityLabel={"Score " + r.score + " out of 100"}
      >
        <Svg width={radius} height={radius * 0.56} viewBox="0 0 160 90">
          <Path
            d="M 10 80 A 70 70 0 0 1 150 80"
            stroke="#243248"
            strokeWidth={13}
            strokeLinecap="round"
            fill="none"
          />
          <Arc
            d="M 10 80 A 70 70 0 0 1 150 80"
            stroke={r.color}
            strokeWidth={13}
            strokeLinecap="round"
            strokeDasharray={[220, 220]}
            strokeDashoffset={progress.interpolate({
              inputRange: [0, 100],
              outputRange: [220, 0],
            })}
            fill="none"
          />
        </Svg>
        <Text
          style={{
            color: r.color,
            fontWeight: "800",
            fontSize: radius * 0.26,
            marginTop: -radius * 0.34,
            letterSpacing: -1.3,
          }}
        >
          {r.score}
          <Text style={{ color: C.sub, fontSize: 11, letterSpacing: 0 }}>
            /100
          </Text>
        </Text>
        <Text
          style={{
            color: r.color,
            fontSize: width < 365 ? 9 : 10,
            marginTop: 5,
            letterSpacing: 0.5,
            fontWeight: "800",
          }}
        >
          {r.score_capped
            ? r.sep_cap
              ? "SEPTEMBER"
              : "DANGER"
            : r.score >= 85
              ? "FULL RISK-ON"
              : r.score >= 65
                ? "CONSTRUCTIVE"
                : r.score >= 35
                  ? "TRANSITIONAL"
                  : "DEFENSIVE"}
        </Text>
      </View>
      <View style={{ flex: 1, gap: 6 }}>
        {(Object.keys(r.points) as (keyof typeof r.points)[]).map((k, i) => {
          const max = fixture.weights[k].max_points,
            p = r.points[k],
            color =
              p / max >= 0.8 ? C.green : p / max >= 0.35 ? C.amber : C.red;
          return (
            <View key={k} style={[ui.row, { gap: 5 }]}>
              <Text style={{ color: C.ink, fontSize: 11, width: 58 }}>
                {
                  [
                    "SPY trend",
                    "Credit TR",
                    "VIX/MOVE",
                    "10Y rates",
                    "Cycle / cal",
                  ][i]
                }
              </Text>
              <View style={ui.track}>
                <View
                  style={{
                    height: 6,
                    borderRadius: 5,
                    width: ((100 * p) / max + "%") as `${number}%`,
                    backgroundColor: color,
                  }}
                />
              </View>
              <Text
                style={{
                  color: C.ink,
                  fontSize: 11,
                  width: 34,
                  textAlign: "right",
                  fontVariant: ["tabular-nums"],
                }}
              >
                {p}/{max}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}
type Props = {
  snap: Snapshot;
  open: (key: Instrument) => void;
  setMode: (v: Mode) => void;
  review?: () => void;
  section?: (i: number, y: number) => void;
};
export default function Dashboard({
  snap,
  open,
  setMode,
  section,
  review,
}: Props) {
  const { inputs: s, result: r } = snap,
    { states: b } = r;
  const { width } = useWindowDimensions();
  const desktop = width >= 970,
    phone = width < 610,
    small = width < 365;
  const ep = s.mode === "extra_patient";
  const core = [C.red, C.amber, C.green][r.core_count],
    gate = r.score_capped ? C.red : r.t65_stress_warning ? C.amber : C.green;
  const header = (
    <View style={{ gap: 10 }}>
      <View style={ui.between}>
        <Text style={ui.label}>
          {small ? "01 / Posture" : "01 / Market posture"}
        </Text>
        <Badge text={"Trend + credit  " + r.core_count + "/2"} color={core} />
      </View>
      {phone ? (
        <View style={{ gap: 2 }} accessible accessibilityLabel={r.stance}>
          <Text style={[ui.title, { fontSize: 27, letterSpacing: -0.9 }]}>
            {r.stance.split(" — ")[0]}
          </Text>
          <Text
            style={{
              color: r.macro_veto ? C.red : C.ink,
              fontSize: 17,
              fontWeight: "500",
            }}
          >
            {r.stance.split(" — ")[1]}
          </Text>
        </View>
      ) : (
        <Text style={[ui.title, { fontSize: 26 }]}>{r.stance}</Text>
      )}
      <Text style={ui.small}>
        {r.macro_veto
          ? "September caps the score at 34 and moves the macro overlay to cash."
          : (ep
              ? "Extra-Patient " + s.epPct.toFixed(1) + "%"
              : "SPY vs. 200-DMA " + fmt(r.trend_diff)) +
            "   ·   Credit " +
            fmt(r.credit_spread) +
            "   ·   T-" +
            s.t}
      </Text>
    </View>
  );
  const pipe: [string, string, string, Instrument][] = [
    ["Core", r.core_count + "/2", core, "CORE_TREND"],
    ["10Y Live ^TNX", badgeText(b.T65), tone(b.T65), "T65"],
    [
      "Year 3 H1 / Sep",
      s.t18 ? "CAUTION" : b.T62,
      s.t18 ? C.red : tone(b.T62),
      s.t18 ? "T18" : "T62",
    ],
    ["VIX/MOVE", b.T11, tone(b.T11), "T11"],
  ];
  const posture = (
    <>
      <View style={{ gap: 8 }}>
        <Text style={ui.label}>Decision pipeline</Text>
        <View style={{ flexDirection: "row", gap: 6 }}>
          {pipe.map(([name, state, color, k], i) => (
            <Pressable
              key={name}
              onPress={() => open(k)}
              accessibilityRole="button"
              style={[
                ui.tile,
                {
                  flex: 1,
                  paddingHorizontal: phone ? 5 : 10,
                  borderColor: color + "55",
                  gap: 5,
                  justifyContent: "space-between",
                },
              ]}
            >
              <Text
                style={{
                  color: C.sub,
                  fontSize: phone ? 10 : 12,
                  fontWeight: "600",
                }}
              >
                0{i + 1} {name}
              </Text>
              <Text
                style={{ color, fontWeight: "800", fontSize: phone ? 10 : 12 }}
              >
                {state.toUpperCase()}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
      <View style={{ flexDirection: phone ? "column" : "row", gap: 8 }}>
        {[
          ["Trend + credit", split(r.core_equity), core],
          ["Macro overlay", r.macro_stance, gate],
          [
            "Re-risk window",
            r.dip_window,
            r.dip_window === "OPEN" ? C.green : tone(r.dip_window),
          ],
        ].map(([label, val, color]) => (
          <View
            key={label}
            style={[ui.tile, phone ? ui.between : { flex: 1 }, { padding: 10 }]}
          >
            <Text style={ui.small}>{label}</Text>
            <Text style={[ui.text, { color, fontWeight: "700", fontSize: 13 }]}>
              {val}
            </Text>
            {desktop && (
              <Text style={[ui.small, { fontSize: 11.5 }]}>
                {label === "Trend + credit"
                  ? ep
                    ? "T-10 & T-0 halves"
                    : "Month-end in " + s.t + " sessions"
                  : label === "Macro overlay"
                    ? r.macro_veto
                      ? "September caution"
                      : r.t65_stress_warning
                        ? "STRESS >80%"
                        : s.vm === "DANGER"
                          ? "VIX/MOVE danger"
                          : "Calendar clear"
                    : r.dip_window === "OPEN"
                      ? "Curve healed"
                      : r.dip_window === "BLOCKED"
                        ? "Gate or stress blocks entry"
                        : "Awaiting confirmation"}
              </Text>
            )}
          </View>
        ))}
      </View>
    </>
  );
  const gauge = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={"Score breakdown, " + r.score + " out of 100"}
      onPress={review}
      style={({ pressed }) => ({ gap: 14, opacity: pressed ? 0.75 : 1 })}
    >
      <View style={ui.between}>
        <View style={[ui.row, { gap: 3 }]}>
          <Text style={ui.label}>Composite score</Text>
          <Feather name="chevron-right" color={C.cyan} size={14} />
        </View>
        <Badge
          color={r.color}
          text={
            r.score_capped
              ? "Score cap ≤ 34"
              : r.score >= 65
                ? "Bullish bias"
                : r.score >= 35
                  ? "Mixed / watch"
                  : "Bearish"
          }
        />
      </View>
      <Gauge snap={snap} />
    </Pressable>
  );
  const cross = (
    <View style={{ gap: 10 }}>
      <Text style={[ui.label, { color: C.cyan }]}>Signal crosstalk</Text>
      {r.crosstalk.map((line) => {
        const p = line.indexOf(":"),
          color = /September Calendar Caution|Systemic Danger|Defensive/.test(
            line,
          )
            ? C.red
            : /Watch|Split|Headwind|Rate-Stress|Fired/.test(line)
              ? C.amber
              : /Neutral/.test(line)
                ? C.cyan
                : C.green;
        return (
          <View key={line} style={{ flexDirection: "row", gap: 9 }}>
            <View
              style={{
                height: 7,
                width: 7,
                borderRadius: 4,
                marginTop: 6,
                backgroundColor: color,
              }}
            />
            <Text style={[ui.small, { flex: 1, lineHeight: 19, fontSize: 13 }]}>
              <Text style={{ fontWeight: "700", color: C.ink }}>
                {line.slice(0, p + 1)}
              </Text>
              {line.slice(p + 1)}
            </Text>
          </View>
        );
      })}
    </View>
  );
  function tile(k: Instrument) {
    const copy = describe(k, s, r),
      state = b[k],
      color =
        k === "T18" && !s.t18
          ? C.green
          : k === "curve" && !r.healed && state === "CONTANGO"
            ? C.amber
            : tone(state);
    return (
      <Pressable
        key={k}
        accessibilityRole="button"
        accessibilityLabel={names[k]}
        onPress={() => open(k)}
        style={({ pressed }) => [
          ui.tile,
          {
            flex: 1,
            borderColor: color + "4C",
            backgroundColor: pressed ? "#1D2E44" : "#0C1526",
            padding: phone ? 8 : 14,
          },
        ]}
      >
        <View style={[ui.row, { gap: 4 }]}>
          <Text style={[ui.text, { fontSize: 13, fontWeight: "600", flex: 1 }]}>
            {k === "CORE_TREND" && ep ? "Extra-Patient" : names[k]}
          </Text>
          <Feather name="chevron-right" size={14} color={C.sub} />
        </View>
        <View
          style={
            phone && !small ? { gap: 6, alignItems: "flex-start" } : ui.between
          }
        >
          <Text
            style={{
              color,
              fontSize: phone ? 16 : 20,
              fontWeight: "700",
              letterSpacing: -0.4,
            }}
          >
            {copy.value}
          </Text>
          <Badge text={state} color={color} />
        </View>
        {k === "T65" && (
          <View style={{ backgroundColor: C.line, borderRadius: 5, height: 5 }}>
            <View
              style={{
                height: 5,
                width: (s.t65 + "%") as `${number}%`,
                backgroundColor: color,
                borderRadius: 5,
              }}
            />
            <View
              style={{
                position: "absolute",
                left: "80%",
                top: -2,
                width: 1,
                height: 9,
                backgroundColor: C.amber,
              }}
            />
          </View>
        )}
        <Text style={ui.small}>{copy.note}</Text>
      </Pressable>
    );
  }
  function grid(keys: Instrument[], cols: number) {
    const n = small ? 1 : phone ? 2 : cols;
    return Array.from({ length: Math.ceil(keys.length / n) }, (_, i) => (
      <View key={i} style={{ flexDirection: "row", gap: 9 }}>
        {keys.slice(i * n, (i + 1) * n).map(tile)}
      </View>
    ));
  }
  return (
    <>
      <View style={{ flexDirection: desktop ? "row" : "column", gap: 14 }}>
        <View style={{ flex: desktop ? 1.25 : undefined }}>
          <Panel stretch={desktop} tint={r.macro_veto ? C.red : core}>
            {header}
            {!desktop && gauge}
            {posture}
          </Panel>
        </View>
        <View style={{ flex: desktop ? 1 : undefined }}>
          <Panel stretch={desktop} tint={r.color}>
            {desktop && gauge}
            {cross}
          </Panel>
        </View>
      </View>
      <Panel measure={(y) => section?.(1, y)}>
        <View style={ui.between}>
          <Text style={ui.label}>02 / Macro gate & cycle</Text>
          <Badge
            text={
              r.sep_cap
                ? "September caution"
                : s.vm === "DANGER"
                  ? "VIX/MOVE danger"
                  : r.t65_stress_warning
                    ? "STRESS >80%"
                    : "No cap"
            }
            color={gate}
          />
        </View>
        {grid(["T65", "T18", "T11", "T62"], width < 820 ? 2 : 4)}
        {Platform.OS === "web" ? (
          <button
            type="button"
            className="hq-compression"
            onClick={() => open("T63")}
            style={{
              cursor: "pointer",
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "space-between",
              gap: 8,
              alignItems: "center",
              border: "1px solid #23334b",
              background: "#162338",
              borderRadius: 10,
              minHeight: 44,
              padding: "11px 12px",
              font: "inherit",
              textAlign: "left",
              color: C.sub,
              fontSize: 14,
            }}
          >
            <span style={{ fontWeight: 600, color: C.cyan }}>
              Options · 63d compression
            </span>
            <span>
              {s.t63.toFixed(1)} percentile · {b.T63} ›
            </span>
          </button>
        ) : (
          <Pressable
            accessibilityRole="button"
            onPress={() => open("T63")}
            style={[
              ui.between,
              { backgroundColor: "#162338", padding: 11, borderRadius: 10 },
            ]}
          >
            <Text style={[ui.small, { color: C.cyan, fontWeight: "600" }]}>
              Options · 63d compression
            </Text>
            <Text style={ui.small}>
              {s.t63.toFixed(1)} percentile · {b.T63} ›
            </Text>
          </Pressable>
        )}
      </Panel>
      <Panel measure={(y) => section?.(2, y)}>
        <View style={ui.between}>
          <Text style={ui.label}>03 / Trend & credit</Text>
          <View style={ui.row}>
            <Button label="Base" onPress={() => setMode("base")} active={!ep} />
            <Button
              label="Extra-Patient"
              onPress={() => setMode("extra_patient")}
              active={ep}
            />
          </View>
        </View>
        {r.near_tie && (
          <View
            style={{ gap: 6, alignItems: "flex-start" }}
            accessibilityRole="alert"
          >
            <Badge text="NEAR-TIE · VERIFY QUOTE" color={C.amber} />
            <Text style={[ui.small, { color: C.amber }]}>
              T-{s.t} ·{" "}
              {[
                Math.abs(r.trend_diff) <= 0.15
                  ? "SPY vs. 200-DMA " + fmt(r.trend_diff, 3)
                  : "",
                Math.abs(r.credit_spread) <= 0.15
                  ? "Hedged credit " + fmt(r.credit_spread, 3)
                  : "",
              ]
                .filter(Boolean)
                .join(" · ")}
              . Check your brokerage quotes before acting.
            </Text>
          </View>
        )}
        {grid(["CORE_TREND", "CORE_CREDIT"], 2)}
        <Text style={ui.small}>
          {ep
            ? "Base trend " + fmt(r.trend_diff)
            : "Extra-Patient " +
              s.epPct.toFixed(1) +
              "% · " +
              r.ep_days +
              " of 126 sessions"}
        </Text>
        <View style={ui.between}>
          <Text style={[ui.text, { fontSize: 13 }]}>
            {ep
              ? "Biweekly · T-10 and T-0 halves"
              : "Month-end · T-" + s.t + " sessions"}
          </Text>
          <Text style={ui.small}>{split(r.core_equity)} projected</Text>
        </View>
      </Panel>
      <Panel measure={(y) => section?.(3, y)}>
        <Text style={ui.label}>04 / Volatility, breadth & rebounds</Text>
        <View style={{ flexDirection: small ? "column" : "row", gap: 8 }}>
          {(["curve", "rvol", "breadth"] as Instrument[]).map(tile)}
        </View>
        {grid(["T74", "T02"], 2)}
      </Panel>
    </>
  );
}
