import React, { useState } from "react";
import {
  View,
  Text,
  TextInput,
  Pressable,
  Modal,
  ScrollView,
  useWindowDimensions,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { History } from "./History";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  Inputs,
  choices,
  fields,
  presets,
  C,
  Instrument,
  Snapshot,
  describe,
  names,
  fmt,
  tone,
} from "./model";
import { Button, ui, Badge } from "./Dashboard";
import { archive } from "./offline";
export function Sheet({
  title,
  children,
  close,
  summary,
}: {
  title: string;
  children: React.ReactNode;
  close: () => void;
  summary?: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const desktop = useWindowDimensions().width >= 768;
  return (
    <Modal
      transparent
      animationType={Platform.OS === "web" ? "none" : "slide"}
      onRequestClose={close}
      statusBarTranslucent
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{
          flex: 1,
          // React Native Web's ModalPortal appends its host to document.body.
          ...(Platform.OS === "web"
            ? ({
                position: "fixed",
                inset: 0,
                width: "100vw",
                height: "100dvh",
                maxHeight: "100dvh",
              } as any)
            : {}),
          backgroundColor: "#030710BB",
          alignItems: "center",
          justifyContent: desktop ? "center" : "flex-end",
        }}
      >
        <Pressable
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
          onPress={close}
          accessibilityLabel="Dismiss"
        />
        <View
          testID="hq-sheet"
          style={{
            borderBottomLeftRadius: desktop ? 24 : 0,
            borderBottomRightRadius: desktop ? 24 : 0,
            width: "100%",
            maxWidth: 670,
            maxHeight: "91%",
            flexShrink: 1,
            borderWidth: 1,
            borderColor: C.line,
            backgroundColor: C.card,
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            padding: 18,
            paddingBottom: Math.max(18, insets.bottom),
            gap: 14,
          }}
        >
          <View style={ui.between}>
            <Text style={[ui.title, { flexShrink: 1 }]}>{title}</Text>
            <Button label="Close" compact onPress={close} icon="x" />
          </View>
          {summary}
          <ScrollView
            style={{ flexShrink: 1 }}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ gap: 14, paddingBottom: 12 }}
          >
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
export function Details({
  simulated = false,
  id,
  snap,
  close,
}: {
  simulated?: boolean;
  id: Instrument;
  snap: Snapshot;
  close: () => void;
}) {
  const { inputs: s, result: r, diagnostics: d } = snap;
  const { value, note, meaning, meta, formula } = describe(id, s, r);
  const vendors: Partial<Record<Instrument, string>> = {
    CORE_TREND: "SPY",
    CORE_CREDIT: "HYG",
    T11: "^MOVE",
    T74: "SPY",
    T02: "SPY",
    T65: "^TNX",
    rvol: "SPY",
    curve: "^VIX",
    breadth: "RSP",
  };
  const provider =
    id === "T18" || id === "T62"
      ? "Calendar"
      : d?.sources[vendors[id] ?? "^GSPC"];
  const source =
    simulated || snap.reference
      ? (simulated ? "Simulation" : "Reference") +
        " · Chart shows observed history"
      : [snap.locked ? "Market close" : "Intraday", snap.day, provider]
          .filter(Boolean)
          .join(" · ");
  const extra: Partial<Record<Instrument, string>> = {
    CORE_TREND:
      s.mode === "base"
        ? r.ep_days + " of 126 sessions at or above the average"
        : "SPY $" + s.spy.toFixed(2) + " · SMA $" + s.sma.toFixed(2),
    CORE_CREDIT:
      "Spread " + fmt(r.credit_spread, 4) + " · dividend-adjusted total return",
    T74: "Last fired " + (snap.state?.last74 ?? "unavailable"),
    T02:
      "Last fired " +
      (snap.state?.last02 ?? "unavailable") +
      " · cooldown " +
      (snap.state?.remaining ?? s.cooldown) +
      " sessions",
    ...(d
      ? {
          T65:
            "^TNX range · " +
            d.rates_min.toFixed(3) +
            "–" +
            d.rates_max.toFixed(3) +
            "%",
          T11:
            "756d VIX mean " +
            d.vix_avg.toFixed(2) +
            " · MOVE " +
            d.move.toFixed(2) +
            " vs " +
            d.move_avg.toFixed(2),
          breadth: d.sectors_above.join(" · "),
        }
      : {}),
  };
  return (
    <Sheet title={names[id]} close={close}>
      <View style={ui.between}>
        <Text style={ui.title}>{value}</Text>
        <Badge text={r.states[id]} color={tone(r.states[id])} />
      </View>
      <Text style={ui.small}>
        {note}
        {extra[id] ? "\n" + extra[id] : ""}
        {id === "CORE_CREDIT" && d?.credit
          ? "\n" +
            d.credit.sessions +
            " sessions · " +
            d.credit.start +
            " to " +
            d.credit.end +
            "\n" +
            Object.entries(d.credit.funds)
              .map(
                ([sym, rec]) =>
                  sym +
                  "  " +
                  rec.start_adj.toFixed(4) +
                  " → " +
                  rec.end_adj.toFixed(4) +
                  " · " +
                  Object.keys(rec.distributions).length +
                  " dividends",
              )
              .join("\n")
          : ""}
      </Text>
      <Text
        style={[
          ui.small,
          { color: simulated || snap.reference ? C.amber : C.sub },
        ]}
      >
        {source}
      </Text>
      <History
        key={id + s.mode}
        cycleStatus={r.states.T62}
        id={id === "CORE_TREND" && s.mode === "extra_patient" ? "EP" : id}
      />
      <Text style={ui.label}>What it means</Text>
      <Text style={ui.text}>{meaning}</Text>
      <Text style={ui.label}>Formula</Text>
      <Text style={[ui.text, { color: C.cyan }]}>{formula}</Text>
      {meta.replication_stats && (
        <>
          <Text style={ui.label}>Replication evidence</Text>
          <Text style={ui.small}>
            {meta.replication_stats.effect_desc}
            {"\n"}
            {meta.replication_stats.verdict}
          </Text>
        </>
      )}
    </Sheet>
  );
}

function Field({
  label,
  value,
  edit,
}: {
  label: string;
  value: number;
  edit: (v: number) => void;
}) {
  const [text, set] = useState(String(+value.toFixed(5)));
  return (
    <View style={{ width: "48%", gap: 6 }}>
      <Text style={ui.small}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        selectTextOnFocus
        keyboardType={
          Platform.OS === "ios" ? "numbers-and-punctuation" : "numeric"
        }
        inputMode={Platform.OS === "web" ? "text" : undefined}
        value={text}
        onChangeText={(v) => {
          v = v.replace(",", ".").replace("−", "-");
          set(v);
          if (v.trim() && Number.isFinite(Number(v))) edit(Number(v));
        }}
        onBlur={() => set(String(+value.toFixed(5)))}
        style={[ui.tile, ui.text, { padding: 10, minHeight: 44, fontSize: 16 }]}
      />
    </View>
  );
}
export function Simulator({
  base,
  snap,
  edit,
  reset,
  close,
  message,
}: {
  base: Inputs;
  snap: Snapshot;
  edit: (s: Inputs) => void;
  reset: () => void;
  close: () => void;
  message: string;
}) {
  const [draft, set] = useState(snap.inputs),
    [preset, pick] = useState(""),
    [revision, version] = useState(0);
  function patch(update: Partial<Inputs>, label = "") {
    const next = { ...(label ? base : draft), ...update, mode: base.mode };
    if (label) version((v) => v + 1);
    pick(label);
    if (!label && update.vm === "ACTIVE" && next.vmDays === 0) next.vmDays = 1;
    if (next.t18) {
      next.t62 = 0;
      next.arming = false;
    }
    if (update.t62 !== undefined) next.arming = false;
    if (update.rv20 !== undefined || update.rv40 !== undefined) {
      const v = Math.max(next.rv20, next.rv40);
      if (v > 0) next.vtExp = 1000 / v;
    }
    set(next);
    edit(next);
  }
  return (
    <Sheet
      title={archive ? "Saved scenarios" : "What-if simulator"}
      close={close}
      summary={
        <>
          <View style={ui.between}>
            <Text style={[ui.title, { color: snap.result.color }]}>
              {snap.result.score}/100
            </Text>
            <Badge
              text={
                snap.result.sep_cap
                  ? "September caution"
                  : snap.result.t65_stress_warning
                    ? "STRESS >80%"
                    : "Core " + snap.result.core_count + "/2"
              }
              color={
                snap.result.t65_stress_warning && !snap.result.score_capped
                  ? C.amber
                  : snap.result.color
              }
            />
            <Button
              label={archive ? "Reset" : "Reset to live"}
              color={C.green}
              active
              onPress={reset}
            />
          </View>
          <Text style={[ui.small, { color: message ? C.amber : C.ink }]}>
            {message || snap.result.stance}
          </Text>
        </>
      }
    >
      <Button label="View dashboard" active onPress={close} />
      {archive && (
        <Text style={ui.small}>
          Prepared from a saved market close. Use the connected app to edit
          individual values.
        </Text>
      )}
      <Text style={ui.label}>Scenarios</Text>
      <View style={[ui.row, { flexWrap: "wrap" }]}>
        {presets.map(([label, delta]) => (
          <Button
            key={label}
            label={label}
            active={preset === label}
            onPress={() => patch(delta, label)}
          />
        ))}
      </View>
      {!archive && (
        <>
          <Text style={ui.label}>Signal overrides</Text>
          <Text style={ui.small}>
            Jan–Jun only (19/19 pos since 1950) · OFF Jul 1
          </Text>
          {choices.map(([key, labels, values], j) => (
            <View key={key} style={ui.between}>
              <Text style={ui.small}>
                {
                  [
                    "September",
                    "VIX / MOVE",
                    "Presidential Year 3 (H1 Only)",
                    "Cycle countdown",
                    "Washout",
                  ][j]
                }
              </Text>
              <View style={[ui.row, { flexWrap: "wrap", gap: 5 }]}>
                {labels.map((v, i) => (
                  <Button
                    key={v}
                    label={v}
                    active={draft[key] === values[i]}
                    onPress={() => patch({ [key]: values[i] })}
                  />
                ))}
              </View>
            </View>
          ))}
          <Text style={ui.label}>Inputs · percentage points</Text>
          <View style={[ui.between, { rowGap: 12 }]}>
            {(Object.keys(fields) as (keyof Inputs)[]).map((k) => (
              <Field
                key={
                  k +
                  revision +
                  (k === "vtExp" ? "-" + draft.rv20 + "-" + draft.rv40 : "")
                }
                label={fields[k]!}
                value={draft[k] as number}
                edit={(value) => patch({ [k]: value })}
              />
            ))}
          </View>
          <Button label="Apply and close" active onPress={close} />
        </>
      )}
    </Sheet>
  );
}
