import React, {
  useRef,
  useEffect,
  useState,
  useContext,
  createContext,
} from "react";
import {
  AppState,
  Platform,
  Text,
  View,
  Switch,
  ActivityIndicator,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Local from "expo-local-authentication";
import * as Keychain from "expo-secure-store";
import * as Capture from "expo-screen-capture";
import { C } from "./model";
import { Button, ui } from "./Dashboard";

const key = "regime.device.lock";
const settings = {
  keychainAccessible: Keychain.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};
export async function readLock() {
  const flag = await Keychain.getItemAsync(key, settings);
  if (flag === "yes" || flag === "no") return flag === "yes";
  if (flag != null) throw Error("Unreadable lock preference");
  if ((await AsyncStorage.getItem("secure")) === "yes") {
    await Keychain.setItemAsync(key, "yes", settings);
    await AsyncStorage.removeItem("secure");
    return true;
  }
  return false;
}
async function screenProtection(on: boolean) {
  if (Platform.OS === "ios") {
    if (on) await Capture.enableAppSwitcherProtectionAsync(1);
    else await Capture.disableAppSwitcherProtectionAsync();
  } else if (Platform.OS === "android") {
    if (on) await Capture.preventScreenCaptureAsync(key);
    else await Capture.allowScreenCaptureAsync(key);
  }
}
type Security = {
  enabled: boolean;
  busy: boolean;
  message: string;
  change: (v: boolean) => void;
  lock: () => void;
};
const Context = createContext<Security | null>(null);
export function LockControl() {
  const auth = useContext(Context);
  if (!auth) return null;
  return (
    <View style={ui.tile}>
      <View style={ui.between}>
        <Text style={[ui.text, { fontWeight: "700", flexShrink: 1 }]}>
          {Platform.OS === "ios" ? "Face ID or Touch ID" : "Biometric lock"}
        </Text>
        <Switch
          accessibilityLabel="Require device unlock"
          disabled={auth.busy}
          value={auth.enabled}
          onValueChange={auth.change}
        />
      </View>
      <Text style={ui.small}>
        Locks when you leave the app. Your device passcode can restore access.
        Widgets and notifications remain separate.
        {Platform.OS === "android"
          ? " Android also blocks screenshots while enabled."
          : ""}
      </Text>
      {auth.enabled && (
        <Button label="Lock now" icon="lock" onPress={auth.lock} />
      )}
      {!!auth.message && (
        <Text style={[ui.small, { color: C.amber }]} accessibilityRole="alert">
          {auth.message}
        </Text>
      )}
    </View>
  );
}
type State = "loading" | "blocked" | "locked" | "open";
export function DeviceGate({ children }: { children: React.ReactNode }) {
  const [state, set] = useState<State>(
    Platform.OS === "web" ? "open" : "loading",
  );
  const [enabled, flag] = useState(false),
    [busy, wait] = useState(false),
    [message, tell] = useState("");
  const active = useRef(true),
    generation = useRef(0),
    guard = useRef(false),
    working = useRef(false),
    background = useRef(AppState.currentState === "background");
  const lock = () => {
    generation.current++;
    tell("");
    if (guard.current) set("locked");
  };
  async function authorize(action: "unlock" | "enable" | "disable") {
    if (working.current || background.current) return;
    const version = generation.current;
    const valid = () =>
      active.current && version === generation.current && !background.current;
    working.current = true;
    wait(true);
    tell("");
    try {
      if (
        action === "enable" &&
        (!(await Local.hasHardwareAsync()) || !(await Local.isEnrolledAsync()))
      ) {
        if (valid()) tell("Set up biometrics in your device settings first.");
        return;
      }
      if (!valid()) return;
      const result = await Local.authenticateAsync({
        promptMessage:
          action === "enable"
            ? "Enable Market Regime HQ lock"
            : action === "disable"
              ? "Turn off Market Regime HQ lock"
              : "Unlock Market Regime HQ",
        disableDeviceFallback: action === "enable",
        biometricsSecurityLevel: "strong",
        requireConfirmation: true,
      });
      if (!valid()) return;
      if (!result.success) {
        tell(
          result.error === "lockout"
            ? "Biometrics locked. Unlock your device and try again."
            : "Verification did not finish. Try again.",
        );
        return;
      }
      if (action === "unlock") {
        set("open");
        return;
      }
      const desired = action === "enable";
      await Keychain.setItemAsync(key, desired ? "yes" : "no", settings);
      guard.current = desired;
      if (!active.current) return;
      flag(desired);
      if (!valid()) set(desired ? "locked" : "open");
      await screenProtection(desired).catch(() =>
        tell("App switcher privacy is unavailable on this device."),
      );
    } catch {
      if (valid()) tell("Could not verify or save this setting. Try again.");
    } finally {
      working.current = false;
      if (active.current) wait(false);
    }
  }
  async function boot() {
    set("loading");
    tell("");
    const version = ++generation.current;
    try {
      const on = await readLock();
      if (!active.current || version !== generation.current) return;
      guard.current = on;
      flag(on);
      if (on) {
        set("locked");
        await screenProtection(true).catch(() =>
          tell("App switcher privacy is unavailable."),
        );
        if (active.current && version === generation.current)
          void authorize("unlock");
      } else set("open");
    } catch {
      if (active.current && version === generation.current) set("blocked");
    }
  }
  useEffect(() => {
    if (Platform.OS === "web") return;
    active.current = true;
    void boot();
    const sub = AppState.addEventListener("change", (s) => {
      background.current = s === "background";
      if (background.current && (guard.current || working.current)) lock();
    });
    return () => {
      active.current = false;
      generation.current++;
      sub.remove();
    };
  }, []);
  if (Platform.OS === "web") return <>{children}</>;
  if (state === "open")
    return (
      <Context.Provider
        value={{
          enabled,
          busy,
          message,
          change: (v) => void authorize(v ? "enable" : "disable"),
          lock,
        }}
      >
        {children}
      </Context.Provider>
    );
  return (
    <View
      style={{
        backgroundColor: C.bg,
        flex: 1,
        padding: 28,
        alignItems: "center",
        justifyContent: "center",
        gap: 16,
      }}
    >
      <Text style={ui.title}>Market Regime HQ</Text>
      {state === "blocked" ? (
        <>
          <Text style={ui.text}>
            Your lock settings are unavailable. Unlock your device and retry.
          </Text>
          <Button label="Retry lock settings" onPress={() => void boot()} />
        </>
      ) : state === "loading" || busy ? (
        <ActivityIndicator color={C.cyan} />
      ) : (
        <Button
          label="Unlock"
          icon="lock"
          active
          onPress={() => void authorize("unlock")}
        />
      )}
      {!!message && (
        <Text style={[ui.small, { color: C.amber }]} accessibilityRole="alert">
          {message}
        </Text>
      )}
    </View>
  );
}
