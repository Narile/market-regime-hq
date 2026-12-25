import React, { useEffect, useState } from "react";
import { Text, View, Platform } from "react-native";
import { Sheet } from "./Sheets";
import { Button, ui, Badge } from "./Dashboard";
import { api, C, Snapshot, presets } from "./model";
import {
  defaults,
  timezone,
  capability,
  alerts,
  loadPrefs,
  Prefs,
} from "./preferences";

type Flip = { signal: string; before: string; after: string; reading: string };
type Event = {
  id: number;
  stamp: string;
  day: string;
  phase: string;
  countdown: number;
  changes: Flip[];
};
type Feed = {
  events: Event[];
  paused: boolean;
  watch: Record<string, string>;
  day: string;
  webKey: string | null;
  native: boolean;
  channels?: string[];
};
const labels: Record<string, string> = {
  T65: "Live ^TNX stress",
  T62: "Presidential Year 3 H1",
  September: "September caution",
  T11: "VIX / MOVE",
  Base: "Base trend",
  "Extra-Patient": "Extra-Patient",
  Credit: "Credit test",
  T02: "Momentum",
  T74: "Washout",
};
const pretty = (s: string) =>
  (
    ({
      ACTIVE: "Bull",
      DANGER: "Systemic danger",
    }) as Record<string, string>
  )[s] ?? s;
const color = (s: string) =>
  ["FAIL", "caution on", "DANGER", "CAUTION"].includes(s)
    ? C.red
    : ["PASS", "caution off", "ACTIVE", "stress off"].includes(s)
      ? C.green
      : ["ARMED", "stress on"].includes(s)
        ? C.amber
        : C.cyan;
const clock = (hour: number) => String(hour).padStart(2, "0") + ":00";

function Changes({ items }: { items: Flip[] }) {
  return (
    <>
      {items.map((row) => (
        <View key={row.signal} style={{ gap: 3 }}>
          <Text style={[ui.text, { fontWeight: "700" }]}>
            {labels[row.signal]}
          </Text>
          <Text style={ui.text}>
            {pretty(row.before)} →{" "}
            <Text style={{ color: color(row.after), fontWeight: "700" }}>
              {pretty(row.after)}
            </Text>
          </Text>
          <Text style={ui.small}>{row.reading}</Text>
        </View>
      ))}
    </>
  );
}
export function PushSettings({ feed }: { feed: Feed }) {
  const [saved, setSaved] = useState<Prefs>(defaults),
    [draft, setDraft] = useState(defaults),
    [busy, wait] = useState(true),
    [message, tell] = useState("");
  useEffect(() => {
    let alive = true;
    loadPrefs()
      .then((p) => {
        if (alive) {
          setSaved(p);
          setDraft(p);
        }
      })
      .catch(() => {
        if (alive) tell("Couldn't read saved settings.");
      })
      .finally(() => {
        if (alive) wait(false);
      });
    return () => {
      alive = false;
    };
  }, []);
  const problem = capability(feed.native, feed.webKey);
  async function apply(enabled: boolean) {
    if (busy) return;
    const next = { ...draft, enabled, zone: timezone() };
    wait(true);
    tell("");
    try {
      await alerts(next, feed.webKey);
      setSaved(next);
      setDraft(next);
      tell(
        enabled ? "Saved for this device." : "Alerts disabled on this device.",
      );
    } catch (err) {
      tell(err instanceof Error ? err.message : "Unable to update alerts.");
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <View style={ui.between}>
        <Text style={ui.label}>Device notifications</Text>
        <Badge
          text={saved.enabled ? "On" : "Off"}
          color={saved.enabled ? C.green : C.sub}
        />
      </View>
      {problem ? (
        <Text style={[ui.text, { color: C.amber }]}>{problem}</Text>
      ) : null}
      {!problem && (
        <View style={ui.tile}>
          <Text style={[ui.text, { fontWeight: "700" }]}>Quiet hours</Text>
          <Text style={ui.small}>
            {timezone().replaceAll("_", " ")} · Equal hours turn quiet time off.
            Changes during quiet hours stay in the activity list.
          </Text>
          {(["start", "end"] as const).map((key) => (
            <View key={key} style={ui.between}>
              <Text style={ui.text}>{key === "start" ? "Start" : "End"}</Text>
              <View style={ui.row}>
                <Button
                  icon="minus"
                  compact
                  label={"Earlier " + key}
                  onPress={() =>
                    setDraft({ ...draft, [key]: (draft[key] + 23) % 24 })
                  }
                />
                <Text style={ui.text}>{clock(draft[key])}</Text>
                <Button
                  icon="plus"
                  compact
                  label={"Later " + key}
                  onPress={() =>
                    setDraft({ ...draft, [key]: (draft[key] + 1) % 24 })
                  }
                />
              </View>
            </View>
          ))}
          {saved.enabled && saved.zone !== timezone() && (
            <Text style={[ui.small, { color: C.amber }]}>
              Save to switch from {saved.zone} to this time zone.
            </Text>
          )}
          <Text style={ui.small}>
            Enabling alerts registers this device for the signals below.
            Delivery needs a running market worker and a verified feed.
          </Text>
          {!busy && (
            <Button
              label={saved.enabled ? "Save quiet hours" : "Enable alerts"}
              active
              icon="bell"
              onPress={() => apply(true)}
            />
          )}
        </View>
      )}
      {busy && <Text style={ui.small}>Checking this device…</Text>}
      {saved.enabled && !busy && (
        <Button
          label="Disable alerts"
          icon="bell-off"
          onPress={() => apply(false)}
        />
      )}
      {!!message && (
        <Text accessibilityRole="alert" style={[ui.small, { color: C.ink }]}>
          {message}
        </Text>
      )}
    </>
  );
}
export function Alerts({
  live,
  preview,
  close,
}: {
  live: Snapshot;
  preview?: Snapshot;
  close: () => void;
}) {
  const [feed, set] = useState<Feed>(),
    [failure, fail] = useState(false),
    [tick, refresh] = useState(0);
  const [tab, choose] = useState<"Activity" | "Signals">("Activity");
  const [example, show] = useState<{ day: string; changes: Flip[] }>(),
    [message, notice] = useState("");
  useEffect(() => {
    let alive = true;
    async function read() {
      try {
        const r = await api<Feed>("alerts");
        if (alive) {
          set(r);
          fail(false);
        }
      } catch {
        if (alive) fail(true);
      }
    }
    void read();
    const poll = setInterval(read, 30000);
    return () => {
      alive = false;
      clearInterval(poll);
    };
  }, [tick]);
  async function demo() {
    notice("Checking changes…");
    try {
      const input = preview?.inputs ?? {
        ...live.inputs,
        ...presets.find(([label]) => label === "10Y Rate-Stress Warning")![1],
      };
      const r = await api<{ day: string; changes: Flip[] }>(
        "alert-preview",
        input,
      );
      show(r);
      notice("");
    } catch {
      notice("Connect to the service to preview changes.");
    }
  }
  return (
    <Sheet
      title="Regime alerts"
      close={close}
      summary={
        <View style={ui.row}>
          {(["Activity", "Signals"] as const).map((k) => (
            <View key={k} style={{ flex: 1 }}>
              <Button
                label={k}
                icon={k === "Activity" ? "activity" : "bell"}
                active={k === tab}
                onPress={() => choose(k)}
              />
            </View>
          ))}
        </View>
      }
    >
      {failure && (
        <>
          <Text style={[ui.text, { color: C.amber }]}>
            Cannot refresh alerts. Check your connection.
          </Text>
          <Button label="Retry" onPress={() => refresh(tick + 1)} />
        </>
      )}
      {!feed && !failure && (
        <Text style={ui.small}>Checking alert history…</Text>
      )}
      {feed && (
        <>
          {feed.paused && (
            <Text style={[ui.tile, ui.text, { color: C.amber }]}>
              Alerts paused until the feed is verified.
            </Text>
          )}
          {tab === "Signals" ? (
            <>
              <Text style={ui.label}>Server checks</Text>
              <View style={[ui.tile, { gap: 6 }]}>
                <Text style={ui.text}>15:30 ET · Confirmation watch</Text>
                <Text style={ui.small}>
                  Month-end for Base and T-10 or month-end for Extra-Patient. A
                  flip or a margin within ±0.50% triggers an alert.
                </Text>
                <Text style={ui.text}>State changes · Both modes</Text>
                <Text style={ui.small}>
                  Rate stress, September, Year 3 H1, VIX / MOVE, washout and
                  momentum. Calendar changes use New York time.
                </Text>
                <Text style={[ui.small, { color: C.cyan }]}>
                  Delivery · In-app
                  {feed.channels?.length
                    ? " · " + feed.channels.join(" · ")
                    : " · No external destination configured"}
                </Text>
              </View>
              <Text style={ui.label}>Monitored signals</Text>
              <View style={ui.tile}>
                {Object.entries(feed.watch).map(([k, v]) => (
                  <View style={ui.between} key={k}>
                    <Text style={ui.text}>{labels[k]}</Text>
                    <Badge text={pretty(v)} color={color(v)} />
                  </View>
                ))}
              </View>
              <Text style={ui.small}>
                Both trend modes are monitored. Credit passes at a strictly
                positive spread. Zero counts as tightening.
              </Text>
            </>
          ) : (
            <>
              <View style={ui.between}>
                <Text style={ui.label}>Recent changes</Text>
                <Button
                  label="Refresh alerts"
                  icon="refresh-cw"
                  compact
                  onPress={() => refresh(tick + 1)}
                />
              </View>
              <Text style={ui.small}>
                Last market snapshot · {feed.day}. Intraday readings can change
                before the close.
              </Text>
              {!feed.events.length && (
                <View style={ui.tile}>
                  <Text style={[ui.text, { fontWeight: "700" }]}>
                    No changes recorded yet
                  </Text>
                  <Text style={ui.small}>
                    The first verified snapshot sets the starting point. The
                    next qualifying change will appear here.
                  </Text>
                </View>
              )}
              <View style={ui.tile}>
                <Text style={[ui.label, { color: C.cyan }]}>Alert preview</Text>
                <Text style={ui.small}>
                  Compare{" "}
                  {preview ? "the current simulation" : "a 10Y stress warning"}{" "}
                  with the latest market snapshot. This sends nothing and leaves
                  history unchanged.
                </Text>
                <Button
                  active
                  label={
                    example
                      ? "Hide preview"
                      : preview
                        ? "Preview simulation"
                        : "Preview 10Y Rate-Stress Warning"
                  }
                  onPress={() => (example ? show(undefined) : void demo())}
                />
                {!!message && <Text style={ui.small}>{message}</Text>}
                {example && (
                  <>
                    <Text style={[ui.small, { color: C.amber }]}>
                      Simulation · Compared with {example.day}
                    </Text>
                    {example.changes.length ? (
                      <Changes items={example.changes} />
                    ) : (
                      <Text style={ui.text}>No alert thresholds crossed.</Text>
                    )}
                  </>
                )}
              </View>
              {feed.events.map((e) => (
                <View key={e.id} style={ui.tile}>
                  <View style={ui.between}>
                    <Badge
                      color={e.phase === "Intraday" ? C.amber : C.cyan}
                      text={
                        e.phase +
                        (e.phase === "Calendar" ? "" : " · T-" + e.countdown)
                      }
                    />
                    <Text style={ui.small}>
                      {new Date(e.stamp).toLocaleString()}
                    </Text>
                  </View>
                  <Changes items={e.changes} />
                </View>
              ))}
            </>
          )}
        </>
      )}
    </Sheet>
  );
}
