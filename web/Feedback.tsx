import React, { useRef, useState } from "react";
import { Text, TextInput, View, Pressable } from "react-native";
import { Feather } from "./Icons";
import { Sheet } from "./Sheets";
import { ui, Button } from "./Dashboard";
import { C, Snapshot, api } from "./model";

export function LiveBar({ onPress }: { onPress: () => void }) {
  return (
    <View style={ui.between}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 7,
          paddingHorizontal: 12,
          paddingVertical: 7,
          borderRadius: 20,
          borderWidth: 1,
          borderColor: "#19534a",
          backgroundColor: "#0B2828",
        }}
      >
        <View
          style={{
            width: 7,
            height: 7,
            borderRadius: 4,
            backgroundColor: C.green,
          }}
        />
        <Text
          style={{
            fontSize: 13,
            fontWeight: "700",
            color: "#6CE9BA",
            letterSpacing: 0.6,
          }}
        >
          v4.3 · LIVE
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Feedback"
        onPress={onPress}
        style={({ pressed }) => [
          ui.row,
          { minHeight: 44, paddingHorizontal: 10, opacity: pressed ? 0.5 : 1 },
        ]}
      >
        <Feather name="message-square" color={C.cyan} size={15} />
        <Text
          style={[ui.text, { fontWeight: "700", color: C.cyan, fontSize: 13 }]}
        >
          Feedback
        </Text>
      </Pressable>
    </View>
  );
}

export function Feedback({
  snap,
  simulation,
  close,
}: {
  snap: Snapshot;
  simulation: boolean;
  close: () => void;
}) {
  const [category, choose] = useState("Idea");
  const [message, edit] = useState("");
  const [status, set] = useState<
    "ready" | "sending" | "sent" | "error" | "short"
  >("ready");
  const key = useRef("");
  const busy = useRef(false);
  function reset() {
    key.current = "";
    set("ready");
  }
  async function send() {
    if (busy.current) return;
    if (message.trim().length < 3) {
      set("short");
      return;
    }
    busy.current = true;
    try {
      set("sending");
      key.current ||= crypto.randomUUID();
      const response = await api<{ ok: boolean }>("feedback", {
        id: key.current,
        category,
        message: message.trim(),
        mode: snap.inputs.mode,
        score: snap.result.score,
        day: snap.day,
        simulation,
      });
      if (!response.ok) throw Error();
      set("sent");
    } catch {
      set("error");
    } finally {
      busy.current = false;
    }
  }
  return (
    <Sheet title="Feedback" close={close}>
      {status === "sent" ? (
        <View style={[ui.tile, { padding: 18, gap: 12 }]}>
          <Feather name="check-circle" color={C.green} size={28} />
          <Text style={ui.title}>Thanks for your feedback</Text>
          <Text style={ui.text}>
            Your feedback was saved privately for the app owner.
          </Text>
          <Button label="Back to dashboard" active onPress={close} />
        </View>
      ) : (
        <>
          <Text style={ui.text}>What should we improve?</Text>
          <View style={[ui.row, { flexWrap: "wrap" }]}>
            {["Idea", "Bug", "Numbers", "Other"].map((name) => (
              <Button
                key={name}
                label={name}
                active={category === name}
                onPress={() => {
                  if (!busy.current) {
                    choose(name);
                    reset();
                  }
                }}
              />
            ))}
          </View>
          <TextInput
            multiline
            maxLength={1200}
            editable={status !== "sending"}
            accessibilityLabel="Your feedback"
            value={message}
            onChangeText={(text) => {
              edit(text);
              reset();
            }}
            placeholder={
              category === "Numbers"
                ? "Which reading looks off? What did you expect?"
                : category === "Bug"
                  ? "Tell us what you tapped and what happened."
                  : "Tell us what worked or what you’d change."
            }
            placeholderTextColor="#8798b1"
            style={[
              ui.tile,
              ui.text,
              {
                fontSize: 16,
                lineHeight: 23,
                minHeight: 132,
                textAlignVertical: "top",
              },
            ]}
          />
          <View style={ui.between}>
            <Text style={ui.small}>
              {simulation
                ? "Simulation"
                : snap.reference
                  ? "Reference"
                  : "Market"}{" "}
              · {snap.day} ·{" "}
              {snap.inputs.mode === "base" ? "Base" : "Extra-Patient"} ·{" "}
              {snap.result.score}/100
            </Text>
            <Text style={ui.small}>{message.length}/1200</Text>
          </View>
          <Text style={ui.small}>
            Only the app owner can read your message. We include the reading
            above. Please leave out personal and financial information.
          </Text>
          {(status === "short" || status === "error") && (
            <Text
              accessibilityRole="alert"
              style={[ui.text, { color: C.amber }]}
            >
              {status === "short"
                ? "Add a few words before sending."
                : "Couldn’t save your feedback. Your text is still here. Try again in a minute."}
            </Text>
          )}
          <Button
            label={status === "sending" ? "Sending…" : "Send feedback"}
            active
            icon="send"
            onPress={send}
          />
        </>
      )}
    </Sheet>
  );
}
