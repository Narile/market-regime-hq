import { LiveBar, Feedback } from "./Feedback";
import React, { useState, useEffect, useRef } from "react";
import {
  Linking,
  AppState,
  Image,
  ActivityIndicator,
  View,
  Text,
  StatusBar,
  ScrollView,
  RefreshControl,
  Platform,
  useWindowDimensions,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { DeviceGate, LockControl } from "./Privacy";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";

import {
  C,
  apiRoot,
  api,
  baseline,
  Inputs,
  Mode,
  Instrument,
  Snapshot,
  Result,
  split,
} from "./model";
import { Navigation } from "./navigation";
import { archive } from "./offline";
import Dashboard, { Button, Badge, ui } from "./Dashboard";
import { Details, Simulator, Sheet } from "./Sheets";
import { watchNotifications } from "./preferences";
import { Alerts } from "./Alerts";
import { ScoreAudit, WidgetPreview, useExpiry } from "./Review";

function HQ() {
  const { width } = useWindowDimensions(),
    phone = width < 760;
  const scroll = useRef<ScrollView>(null);
  const scrollY = useRef(0);
  const pull = useRef<{ x: number; y: number; ready: boolean } | null>(null);
  const [pullText, setPullText] = useState("");
  const offsets = useRef([0, 0, 0, 0]);
  const [area, focusArea] = useState(0);
  const [loaded, ready] = useState(false);

  const [last, checked] = useState("");
  function jump(i: number) {
    scroll.current?.scrollTo({
      y: Math.max(0, offsets.current[i] - 8),
      animated: true,
    });
    focusArea(i);
    if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
  }
  const [live, save] = useState(baseline),
    [mode, choose] = useState<Mode>("base"),
    [preview, show] = useState<Snapshot>();
  const [panel, open] = useState<
    | Instrument
    | "simulator"
    | "preferences"
    | "alerts"
    | "score"
    | "feedback"
    | "widgets"
    | null
  >(null);
  const [offline, disconnect] = useState(false),
    [busy, loading] = useState(false),
    [message, notify] = useState("");
  const [simError, report] = useState(""),
    [draft, edit] = useState<Inputs>();
  useEffect(() => {
    if (!archive) return watchNotifications(() => open("alerts"));
  }, []);
  const request = useRef(0),
    interaction = useRef(0),
    timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Apply the server-scored next calendar state at ET midnight, even if offline.
  useEffect(() => {
    const change = live.calendar_next;
    if (!change || archive) return;
    const timer = setTimeout(
      () => {
        save((now) =>
          now === live
            ? {
                ...live,
                inputs: change.inputs,
                result: change.result,
                calendar_next: undefined,
              }
            : now,
        );
        void refresh(mode);
      },
      Math.max(0, change.at * 1000 - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [live, mode]);
  const snap = preview ?? live;
  const isStale = useExpiry(live);
  const close = () => {
    open(null);
    notify("");
  };
  async function cached(selected: Mode) {
    try {
      const raw = await AsyncStorage.getItem("snapshot:prod43:" + selected);
      if (raw) {
        const stored = JSON.parse(raw);
        if (
          stored?.inputs?.mode === selected &&
          stored.day &&
          stored.result?.states &&
          Array.isArray(stored.result?.crosstalk)
        )
          return stored as Snapshot;
      }
    } catch {}
    return undefined;
  }
  async function refresh(selected: Mode, manual = false) {
    const id = ++request.current;
    loading(true);
    try {
      const current = await api<Snapshot>("snapshot?mode=" + selected);
      if (
        !current?.result?.states ||
        !current.day ||
        current.inputs?.mode !== selected
      )
        throw Error("Incomplete market reading");
      if (id !== request.current) return;
      save(current);
      if (current.refreshing && !archive) {
        setTimeout(() => {
          if (id === request.current) void refresh(selected);
        }, 6000);
      }
      const now = new Date().toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit",
      });
      checked(now);
      if (manual) {
        notify(
          current.fault || current.stale
            ? "No newer verified close"
            : "Checked at " + now + " · " + current.day,
        );
        clearTimeout(timer.current);
        timer.current = setTimeout(() => notify(""), 2500);
      }
      disconnect(false);
      if (!archive) {
        void AsyncStorage.setItem(
          "snapshot:prod43:" + selected,
          JSON.stringify(current),
        ).catch(() => {});
        const other = selected === "base" ? "extra_patient" : "base";
        void api<Snapshot>("snapshot?mode=" + other)
          .then((value) => {
            if (
              id === request.current &&
              value.inputs.mode === other &&
              value.day === current.day
            )
              return AsyncStorage.setItem(
                "snapshot:prod43:" + other,
                JSON.stringify(value),
              );
          })
          .catch(() => {});
      }
    } catch {
      const saved = await cached(selected);
      if (id !== request.current) return;
      disconnect(true);
      if (manual) {
        notify("Unable to sync. Check your connection.");
        clearTimeout(timer.current);
        timer.current = setTimeout(() => notify(""), 3000);
      }
      if (saved)
        save(
          saved.calendar_next && saved.calendar_next.at * 1000 <= Date.now()
            ? {
                ...saved,
                inputs: saved.calendar_next.inputs,
                result: saved.calendar_next.result,
                calendar_next: undefined,
              }
            : saved,
        );
      else if (selected === "base") save(baseline);
      else {
        choose("base");
        notify("No cached Extra-Patient snapshot.");
      }
    } finally {
      if (id === request.current) {
        loading(false);
        ready(true);
      }
    }
  }
  useEffect(() => {
    refresh(mode);
    if (archive)
      return () => {
        request.current++;
      };
    const poll = setInterval(() => refresh(mode), 15 * 60 * 1000);
    const online = () => refresh(mode);
    const loseConnection = () => disconnect(true);
    if (Platform.OS === "web") {
      window.addEventListener("online", online);
      window.addEventListener("offline", loseConnection);
    }
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") refresh(mode);
    });
    return () => {
      request.current++;
      if (Platform.OS === "web") {
        window.removeEventListener("online", online);
        window.removeEventListener("offline", loseConnection);
      }
      clearInterval(poll);
      sub.remove();
    };
  }, [mode]);
  useEffect(() => {
    if (!draft) return;
    const id = ++interaction.current;
    report("Calculating…");
    const s = { ...draft, mode };
    const wait = setTimeout(
      () =>
        api<Result>("simulate", s)
          .then((result) => {
            if (id === interaction.current) {
              show({ day: live.day, inputs: s, result });
              report("");
            }
          })
          .catch((e) => {
            if (id === interaction.current)
              report(
                e.message === "Check the input ranges."
                  ? e.message
                  : "Simulation requires the HQ service.",
              );
          }),
      archive ? 0 : 140,
    );
    return () => {
      clearTimeout(wait);
      interaction.current++;
    };
  }, [draft, mode]);
  function reset() {
    interaction.current++;
    edit(undefined);
    show(undefined);
    report("");
    close();
  }
  function change(next: Mode) {
    if (next !== mode && Platform.OS !== "web")
      Haptics.selectionAsync().catch(() => {});
    choose(next);
  }
  async function copy() {
    try {
      await Clipboard.setStringAsync(
        "Market Regime HQ · " +
          (preview ? "Simulation" : live.reference ? "Reference" : live.day) +
          " | Score " +
          snap.result.score +
          "/100 | " +
          snap.result.stance +
          " | Trend + Credit " +
          snap.result.core_count +
          "/2 | 10Y range " +
          snap.inputs.t65.toFixed(1) +
          "% | VIX/MOVE " +
          snap.inputs.vm +
          " | Macro " +
          snap.result.macro_stance,
      );
      notify("Summary copied");
    } catch {
      notify("Clipboard unavailable");
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => notify(""), 2500);
  }
  if (!loaded)
    return (
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: C.bg,
          gap: 14,
        }}
      >
        <Image
          source={require("./public/hq-180.png")}
          style={{ width: 64, height: 64, borderRadius: 17 }}
        />
        <Text style={ui.title}>Market Regime HQ</Text>
        <ActivityIndicator color={C.cyan} />
      </View>
    );
  const source = archive
    ? "Saved close"
    : live.reference
      ? "Reference"
      : live.locked
        ? "Market close"
        : "Intraday · Delayed";
  const status = archive
    ? "Offline copy · Saved scenarios and charts only"
    : isStale
      ? offline
        ? "STALE FEED · Offline · Last saved values"
        : "STALE FEED · Alerts paused"
      : offline
        ? live.reference
          ? "Offline · Reference only"
          : "Offline · Cached close, freshness unverified"
        : live.fault
          ? "Feed on hold · Alerts paused · " + live.fault
          : "";
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
      <StatusBar barStyle="light-content" />
      <ScrollView
        ref={scroll}
        scrollEventThrottle={64}
        onTouchStart={(e) => {
          if (Platform.OS !== "web" || archive) return;
          const t = e.nativeEvent.touches;
          pull.current =
            !busy && !panel && scrollY.current <= 1 && t.length === 1
              ? { x: t[0].pageX, y: t[0].pageY, ready: false }
              : null;
          setPullText("");
        }}
        onTouchMove={(e) => {
          const start = pull.current;
          if (!start) return;
          const t = e.nativeEvent.touches;
          if (
            t.length !== 1 ||
            scrollY.current > 1 ||
            Math.abs(t[0].pageX - start.x) > 48 ||
            t[0].pageY < start.y - 8
          ) {
            pull.current = null;
            setPullText("");
            return;
          }
          const distance = t[0].pageY - start.y;
          start.ready = distance >= 78;
          setPullText(
            start.ready
              ? "Release to refresh"
              : distance > 16
                ? "Pull to refresh"
                : "",
          );
        }}
        onTouchEnd={() => {
          if (!pull.current) return;
          if (pull.current.ready && !busy && scrollY.current <= 1)
            void refresh(mode, true);
          pull.current = null;
          setPullText("");
        }}
        onTouchCancel={() => {
          if (!pull.current) return;
          pull.current = null;
          setPullText("");
        }}
        onScroll={(e) => {
          const { contentOffset, contentSize, layoutMeasurement } =
            e.nativeEvent;
          scrollY.current = contentOffset.y;
          let i = 0;
          if (contentOffset.y > 16) {
            for (let j = 1; j < 4; j++)
              if (
                offsets.current[j] > 0 &&
                offsets.current[j] <= contentOffset.y + 56
              )
                i = j;
            if (
              contentOffset.y + layoutMeasurement.height >=
              contentSize.height - 3
            )
              i = 3;
          }
          focusArea(i);
        }}
        refreshControl={
          archive || Platform.OS === "web" ? undefined : (
            <RefreshControl
              refreshing={busy}
              onRefresh={() => refresh(mode, true)}
              tintColor={C.cyan}
            />
          )
        }
        contentContainerStyle={{
          width: "100%",
          maxWidth: 1380,
          alignSelf: "center",
          padding: phone ? 12 : 22,
          gap: 14,
          paddingBottom: 36,
        }}
      >
        <View style={[ui.between, { flexWrap: "nowrap", gap: 4 }]}>
          <View style={[ui.row, { gap: phone ? 7 : 11, flex: 1 }]}>
            <Image
              source={require("./public/hq-180.png")}
              style={{
                width: phone ? 36 : 44,
                height: phone ? 36 : 44,
                borderRadius: 12,
              }}
            />
            <View style={{ gap: 3, flex: 1 }}>
              <Text style={[ui.title, { fontSize: phone ? 16 : 19 }]}>
                {width < 350
                  ? "Regime HQ"
                  : width < 860
                    ? "Market Regime HQ"
                    : "Market Regime Super-Composite"}
              </Text>
              <View style={[ui.row, { gap: 5 }]}>
                <View
                  style={{
                    backgroundColor: status || preview ? C.amber : C.green,
                    width: 6,
                    height: 6,
                    borderRadius: 3,
                  }}
                />
                <Text
                  style={[
                    ui.small,
                    { fontSize: phone ? 11 : 12, flexShrink: 1 },
                  ]}
                >
                  {preview ? "Simulation" : source} · {live.day}
                </Text>
              </View>
            </View>
          </View>
          <View style={[ui.row, { gap: 5 }]}>
            {!archive && (
              <Button
                label="Alerts"
                icon="bell"
                compact={width < 945}
                onPress={() => open("alerts")}
              />
            )}
            {!archive && width >= 465 && (
              <Button
                icon="refresh-cw"
                compact={phone}
                label={busy ? "Syncing" : "Sync"}
                onPress={() => refresh(mode, true)}
                active={busy}
              />
            )}
            {!phone && (
              <Button
                icon="sliders"
                label={archive ? "Scenarios" : "Simulator"}
                onPress={() => open("simulator")}
                active={!!preview}
              />
            )}
            {!phone && <Button icon="copy" label="Copy" onPress={copy} />}

            <Button
              icon="settings"
              compact
              label="Settings"
              onPress={() => open("preferences")}
            />
          </View>
        </View>
        <LiveBar onPress={() => open("feedback")} />
        {!!pullText && (
          <Text style={[ui.small, { color: C.cyan, textAlign: "center" }]}>
            {pullText}
          </Text>
        )}
        {live.refreshing && !offline && (
          <Text style={[ui.small, { color: C.cyan }]}>
            Checking for a new market reading…
          </Text>
        )}
        {!!status && (
          <Text
            accessibilityRole="alert"
            style={[ui.tile, ui.text, { color: C.amber, borderColor: C.amber }]}
          >
            {status}
          </Text>
        )}
        {!!message && !panel && (
          <Text style={[ui.small, { color: C.cyan }]}>{message}</Text>
        )}
        {panel !== "simulator" && (draft || preview) && (
          <View style={ui.between}>
            <Badge text="What-if simulator" color={C.amber} />
            <Button
              label={archive ? "Reset" : "Reset to live"}
              active
              onPress={reset}
            />
          </View>
        )}
        {!!simError && !panel && (
          <Text style={[ui.small, { color: C.amber }]}>{simError}</Text>
        )}
        <Dashboard
          snap={snap}
          open={open}
          review={() => open("score")}
          setMode={change}
          section={(i, y) => {
            offsets.current[i] = y;
          }}
        />
        <View style={ui.between}>
          <Text style={ui.small}>Market Regime HQ · v4.3</Text>
          <Text style={ui.small}>
            {preview
              ? "No effect on live signals"
              : live.reference
                ? "Reference only"
                : (live.diagnostics?.sources.SPY ?? "") +
                  "  ·  " +
                  source +
                  "  ·  " +
                  live.day}
          </Text>
        </View>
      </ScrollView>
      {phone && (
        <Navigation
          current={area}
          jump={jump}
          simulate={() => open("simulator")}
          sim={!!preview}
        />
      )}
      {panel === "feedback" ? (
        <Feedback snap={snap} simulation={!!preview} close={close} />
      ) : panel === "score" ? (
        <ScoreAudit snap={snap} simulated={!!preview} close={close} />
      ) : panel === "widgets" ? (
        <WidgetPreview live={live} offline={offline} close={close} />
      ) : panel === "alerts" ? (
        <Alerts live={live} preview={preview} close={close} />
      ) : panel === "simulator" ? (
        <Simulator
          snap={snap}
          base={{ ...live.inputs, mode }}
          edit={edit}
          close={close}
          reset={reset}
          message={simError}
        />
      ) : panel === "preferences" ? (
        <Sheet title="Settings" close={close}>
          <View style={[ui.row, { flexWrap: "wrap" }]}>
            <Button label="Copy summary" icon="copy" onPress={copy} />
            {!archive && (
              <Button
                label="Regime alerts"
                icon="bell"
                onPress={() => open("alerts")}
              />
            )}
            {!archive && (
              <Button
                label="Sync"
                icon="refresh-cw"
                onPress={() => refresh(mode, true)}
              />
            )}
          </View>
          <Button
            label="Verification reports"
            icon="check-circle"
            onPress={() => window.location.assign("/files/")}
          />
          <Button
            label="Send feedback"
            icon="message-square"
            onPress={() => open("feedback")}
          />
          <Button
            label="Share app link"
            icon="share"
            onPress={async () => {
              try {
                const url = window.location.origin + "/";
                if (navigator.share)
                  await navigator.share({
                    title: "Market Regime HQ · v4.3",
                    url,
                  });
                else {
                  await Clipboard.setStringAsync(url);
                  notify("App link copied");
                }
              } catch (e) {
                if ((e as Error).name !== "AbortError")
                  notify("Copy the address from your browser to share.");
              }
            }}
          />
          <Button
            label="Home Screen widgets"
            icon="grid"
            onPress={() => open("widgets")}
          />
          <Button
            label="Score breakdown"
            icon="pie-chart"
            onPress={() => open("score")}
          />
          {!archive && (
            <View style={{ gap: 6 }}>
              <Button
                label="Download Regime Ledger (CSV)"
                icon="download"
                onPress={() => {
                  const href = apiRoot + "/api/ledger.csv";
                  if (Platform.OS === "web") window.location.assign(href);
                  else
                    void Linking.openURL(href).catch(() =>
                      notify(
                        "Unable to open the ledger. Check the service address.",
                      ),
                    );
                }}
              />
              <Text style={ui.small}>
                Locked Base readings · 16:15 ET on NYSE sessions. The file
                includes the 126-session Extra-Patient percentage.
              </Text>
            </View>
          )}
          <Text style={ui.label}>Feed status</Text>
          <Text style={ui.small}>
            The server locks verified closes at 16:15 ET. Delayed or incomplete
            feeds keep the last verified reading.
          </Text>
          <Text style={ui.text}>{status || source + " · " + live.day}</Text>
          {!!live.expires_at && !archive && (
            <Text style={ui.small}>
              Oldest market date {live.oldest_day} · Stale from{" "}
              {new Date(live.expires_at * 1000).toLocaleString()} local time
              unless refreshed.
            </Text>
          )}
          {!!last && !archive && (
            <Text style={ui.small}>
              Last checked at {last} · Market data may be delayed
            </Text>
          )}
          {live.diagnostics && (
            <Text style={ui.small}>
              {live.diagnostics.sources.HYG} · HYG/LQD adjusted close{"\n"}
              ^TNX · {live.diagnostics.sources["^TNX"]} · {live.day} ·{" "}
              {new Date(live.diagnostics.tnx_at).toLocaleTimeString("en-US", {
                timeZone: "America/New_York",
                hour12: false,
              })}{" "}
              ET
              {"\n"}
              {live.inputs.y10.toFixed(3)}% · Same-session quote before 16:00 ET
              {"\n"}Next session close {live.execution}
            </Text>
          )}
          {Platform.OS !== "web" ? (
            <LockControl />
          ) : (
            !archive && (
              <View style={[ui.tile, { gap: 8 }]}>
                <Text style={ui.label}>Add to iPhone or iPad</Text>
                <Text style={ui.text}>
                  Open this link in Safari. Tap Share, then Add to Home Screen.
                  Turn on Open as Web App if offered, then tap Add.
                </Text>
                <Text style={ui.small}>
                  Confirm time-sensitive quotes with your brokerage before
                  acting.
                </Text>
              </View>
            )
          )}
          {!!message && (
            <Text style={[ui.small, { color: C.amber }]}>{message}</Text>
          )}
        </Sheet>
      ) : panel ? (
        <Details id={panel} simulated={!!preview} snap={snap} close={close} />
      ) : null}
    </SafeAreaView>
  );
}
export default function App() {
  return (
    <SafeAreaProvider>
      <DeviceGate>
        <HQ />
      </DeviceGate>
    </SafeAreaProvider>
  );
}
