import React, { useEffect, useMemo, useState } from "react";
import { Text, View, Pressable, Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Svg, {
  Path,
  Circle,
  Line,
  Defs,
  LinearGradient,
  Stop,
} from "react-native-svg";
import { C, api, ChartData, Instrument, fmt } from "./model";
import { archive } from "./offline";
import { Button, ui } from "./Dashboard";

type Key = Instrument | "EP";
const ranges = ["1Y", "5Y", "10Y", "Max"] as const;
type Range = (typeof ranges)[number];
const guides: Record<Key, [string, number[], string]> = {
  CORE_TREND: ["SPY vs. 200-day average", [0], "Pass at 0% or above"],
  EP: ["Sessions at or above the 200-day average", [20], "Pass at 20% or above"],
  CORE_CREDIT: [
    "63-session spread",
    [-1, 0],
    "Pass at ≥0% · Tightening from −1% up to 0%",
  ],
  T65: ["10Y yield in its 63-session range", [80], "Veto above 80%"],
  T18: ["September window", [], "September activates the veto"],
  T11: [
    "Daily VIX / MOVE trigger",
    [],
    "Daily trigger before the 63-session hold",
  ],
  T62: ["Presidential year 3", [], "Year 3 before the macro gate"],
  T63: ["Range percentile", [5], "Carry below the 5th percentile"],
  T74: [
    "Volatility-target exposure",
    [25, 30],
    "Arm at ≤25% · Fire at ≥30% once armed",
  ],
  T02: ["28-session SPX return", [16], "Thrust at ≥16% outside the cooldown"],
  T44: [
    "Revised payroll growth",
    [0, 1.12],
    "Stall below 1.12% · Contraction below 0%",
  ],
  curve: ["VIX / VIX3M", [0.98, 1], "Backwardation at 1.00× or above"],
  rvol: [
    "Annualized realized volatility",
    [22, 28],
    "Elevated at 22% · Stress at 28%",
  ],
  breadth: [
    "Sectors above their 50-day average",
    [2, 6],
    "Washout below 2 · Strong from 6",
  ],
};
export function reading(id: Key, n: number) {
  switch (id) {
    case "T18":
      return n ? "Veto" : "Off";
    case "T62":
      return n ? "Year 3" : "Off-cycle";
    case "T11":
      return n > 0 ? "Bull" : n < 0 ? "Danger" : "Neutral";
    case "breadth":
      return n + "/9";
    case "curve":
      return n.toFixed(3) + "×";
    case "T63":
      return n.toFixed(1) + " pct";
    case "CORE_TREND":
    case "CORE_CREDIT":
    case "T02":
    case "T44":
      return fmt(n, id === "CORE_CREDIT" ? 4 : 2);
    default:
      return n.toFixed(2) + "%";
  }
}
export function sample(chart: ChartData, range: Range) {
  if (range === "1Y") return chart.recent;
  if (range === "Max") return chart.long;
  const end = chart.long.at(-1)?.[0];
  if (!end) return [];
  const cutoff = Number(end.slice(0, 4)) - parseInt(range) + end.slice(4);
  return chart.long.filter(([d]) => d >= cutoff);
}
function valid(c: ChartData) {
  return [c?.long, c?.recent].every(
    (a) =>
      Array.isArray(a) &&
      a.length > 0 &&
      a.every(([day, v]) => typeof day === "string" && Number.isFinite(v)),
  );
}
export function History({ id }: { id: Key }) {
  const [chart, set] = useState<ChartData>(),
    [loading, load] = useState(true),
    [saved, cache] = useState(false),
    [retry, attempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    const key = "chart:v42:" + id;
    load(true);
    (async () => {
      try {
        const data = await api<ChartData>("chart/" + id);
        if (!valid(data)) throw Error("Chart unavailable");
        if (cancelled) return;
        set(data);
        cache(false);
        if (!archive)
          void AsyncStorage.setItem(key, JSON.stringify(data)).catch(() => {});
      } catch {
        if (!archive) {
          try {
            const data = JSON.parse(
              (await AsyncStorage.getItem(key)) || "null",
            );
            if (!cancelled && valid(data)) {
              set(data);
              cache(true);
            }
          } catch {}
        }
      } finally {
        if (!cancelled) load(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id, retry]);
  if (!chart)
    return (
      <View style={ui.tile}>
        <Text style={ui.small}>
          {loading
            ? "Loading history…"
            : "No chart available. The current reading is shown above."}
        </Text>
        {!loading && !archive && (
          <Button label="Retry chart" onPress={() => attempt(retry + 1)} />
        )}
      </View>
    );
  return <Plot id={id} chart={chart} cached={saved} />;
}

export function Plot({
  id,
  chart,
  cached,
}: {
  id: Key;
  chart: ChartData;
  cached: boolean;
}) {
  const [range, period] = useState<Range>("1Y"),
    [index, select] = useState(-1),
    [width, measure] = useState(274);
  const [label, rules, legend] = guides[id];
  const discrete = ["T11", "T18", "T62", "breadth"].includes(id);
  const points = useMemo(() => sample(chart, range), [chart, range]);
  const last = points.length - 1;
  const i = index < 0 ? last : Math.min(index, last);
  const { x, y, path, min, max } = useMemo(() => {
    const vals = points.map((p) => p[1]),
      min = Math.min(...vals),
      max = Math.max(...vals);
    const bounds =
      id === "T11" ? [-1, 1] : id === "T18" || id === "T62" ? [0, 1] : rules;
    const lo = Math.min(min, ...bounds),
      hi = Math.max(max, ...bounds);
    const x = (j: number) =>
      7 + ((width - 14) * j) / Math.max(1, vals.length - 1);
    const y = (num: number) =>
      hi === lo ? 72 : 132 - (120 * (num - lo)) / (hi - lo);
    const path = vals
      .map(
        (v, j) =>
          (j === 0 ? "M" : discrete ? "H" + x(j) + " V" : "L") +
          (j > 0 && discrete ? "" : x(j) + " ") +
          y(v),
      )
      .join(" ");
    return { x, y, path, min, max };
  }, [points, width, id, rules, discrete]);
  const update = (px: number) =>
    select(
      Math.min(
        last,
        Math.max(0, Math.round(((px - 7) / Math.max(1, width - 14)) * last)),
      ),
    );
  const [day, value] = points[i];
  const adjust = (dir: number) => select(Math.min(last, Math.max(0, i + dir)));
  const monthly = range !== "1Y" || id === "T44";
  const showDate = (date: string) => (id === "T44" ? date.slice(0, 7) : date);
  return (
    <View style={[ui.tile, { gap: 10 }]}>
      <View style={ui.between}>
        <Text style={[ui.label, { fontSize: 10, flexShrink: 1 }]}>{label}</Text>
        {cached && <Text style={[ui.small, { color: C.amber }]}>Cached</Text>}
      </View>
      <View style={[ui.row, { gap: 3 }]}>
        {ranges.map((key) => (
          <Pressable
            key={key}
            accessibilityRole="button"
            accessibilityLabel={key}
            accessibilityState={{ selected: key === range }}
            style={{
              flex: 1,
              alignItems: "center",
              justifyContent: "center",
              minHeight: 44,
              borderRadius: 9,
              backgroundColor: key === range ? "#15334a" : "#111d30",
            }}
            onPress={() => {
              period(key);
              select(-1);
            }}
          >
            <Text
              style={[
                ui.text,
                {
                  fontSize: 13,
                  color: key === range ? C.cyan : C.sub,
                  fontWeight: "700",
                },
              ]}
            >
              {key}
            </Text>
          </Pressable>
        ))}
      </View>
      <View style={ui.between}>
        <Button
          compact
          label="Previous observation"
          icon="chevron-left"
          onPress={() => adjust(-1)}
        />
        <View
          style={{ alignItems: "center", flex: 1 }}
          accessibilityLiveRegion="polite"
        >
          <Text style={[ui.title, { color: C.cyan, fontSize: 19 }]}>
            {reading(id, value)}
          </Text>
          <Text style={ui.small}>{showDate(day)}</Text>
        </View>
        <Button
          compact
          label="Next observation"
          icon="chevron-right"
          onPress={() => adjust(1)}
        />
      </View>
      <View
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{
          min: 0,
          max: last,
          now: i,
          text: showDate(day) + " " + reading(id, value),
        }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={(e) =>
          adjust(e.nativeEvent.actionName === "increment" ? 1 : -1)
        }
        onLayout={(e) => {
          const w = e.nativeEvent.layout.width;
          if (w > 20) measure(w);
        }}
        style={
          Platform.OS === "web"
            ? ({
                touchAction: "pan-y",
                userSelect: "none",
                cursor: "crosshair",
              } as any)
            : undefined
        }
        onStartShouldSetResponder={() => true}
        onResponderGrant={(e) => update(e.nativeEvent.locationX)}
        onResponderMove={(e) => update(e.nativeEvent.locationX)}
      >
        <Svg width="100%" height={144} pointerEvents="none">
          <Defs>
            <LinearGradient id="historyFill" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={C.cyan} stopOpacity={0.23} />
              <Stop offset="1" stopColor={C.cyan} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          {[12, 72, 132].map((h) => (
            <Line key={h} x1={7} x2={width - 7} y1={h} y2={h} stroke={C.line} />
          ))}
          <Path
            d={path + " L" + x(last) + " 142 L7 142 Z"}
            fill="url(#historyFill)"
          />
          {rules.map((n) => (
            <Line
              key={n}
              x1={7}
              x2={width - 7}
              y1={y(n)}
              y2={y(n)}
              stroke={C.amber}
              strokeDasharray="4 4"
              strokeOpacity={0.8}
            />
          ))}
          <Path
            d={path}
            fill="none"
            stroke={C.cyan}
            strokeWidth={1.65}
            strokeLinejoin="round"
          />
          <Line
            x1={x(i)}
            x2={x(i)}
            y1={3}
            y2={141}
            stroke={C.ink}
            strokeDasharray="3 3"
          />
          <Circle
            cx={x(i)}
            cy={y(value)}
            r={5}
            fill={C.cyan}
            stroke={C.ink}
            strokeWidth={2}
          />
        </Svg>
      </View>
      <View style={ui.between}>
        <Text style={ui.small}>{showDate(points[0][0])}</Text>
        <Text style={ui.small}>{showDate(points[last][0])}</Text>
      </View>
      <Text style={[ui.small, { color: rules.length ? C.amber : C.sub }]}>
        {legend}
      </Text>
      {!discrete && (
        <View style={ui.between}>
          <Text style={ui.small}>Low {reading(id, min)}</Text>
          <Text style={ui.small}>High {reading(id, max)}</Text>
        </View>
      )}
      <View style={ui.between}>
        <Text style={ui.small}>
          {points.length} {monthly ? "monthly" : "daily"} readings
        </Text>
        {i === last ? (
          <Text style={ui.small}>Drag to inspect</Text>
        ) : (
          <Button label="Latest" active onPress={() => select(-1)} />
        )}
      </View>
    </View>
  );
}
