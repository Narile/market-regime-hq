import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import { api } from "./model";

export type Prefs = {
  enabled: boolean;
  start: number;
  end: number;
  zone: string;
};
export const timezone = () =>
  Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
export const defaults: Prefs = {
  enabled: false,
  start: 22,
  end: 7,
  zone: timezone(),
};
const projectId =
  Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId;

export function capability(native: boolean, key: string | null) {
  if (Platform.OS !== "web")
    return native && projectId
      ? ""
      : "Native push needs a signed build and an enabled Expo server.";
  if (!key) return "Web Push is unavailable on this server.";
  if (
    !window.isSecureContext ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window)
  )
    return "On iPhone or iPad, use Safari → Share → Add to Home Screen. Open that icon on iOS or iPadOS 16.4 or later to enable alerts.";
  if (Notification.permission === "denied")
    return "Allow notifications for this app in system settings, then reopen Alerts.";
  return "";
}

async function webAlerts(p: Prefs, key: string | null) {
  if (!("serviceWorker" in navigator))
    throw Error("Open your Home Screen app to manage alerts.");
  // iOS requires the permission request to begin inside the button gesture.
  if (
    p.enabled &&
    Notification.permission !== "granted" &&
    (await Notification.requestPermission()) !== "granted"
  )
    throw Error(
      "Notifications were not allowed. You can still read signal changes here.",
    );
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration?.active)
    throw Error("The app is still installing. Reload and try again.");
  const manager = registration.pushManager;
  const existing = await manager.getSubscription();
  let sub = existing;
  if (p.enabled && !sub && key) {
    const decoded = atob(
      key
        .replace(/-/g, "+")
        .replace(/_/g, "/")
        .padEnd(Math.ceil(key.length / 4) * 4, "="),
    );
    sub = await manager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: Uint8Array.from(decoded, (v) => v.charCodeAt(0)),
    });
  }
  if (!sub) {
    if (p.enabled) throw Error("Could not subscribe this device.");
    return;
  }
  try {
    await api("alerts/web", { ...p, subscription: sub.toJSON() });
  } catch {
    if (!existing) await sub.unsubscribe().catch(() => {});
    throw Error(
      "Couldn't save notification settings. Check the connection and try again.",
    );
  }
  if (!p.enabled) await sub.unsubscribe().catch(() => {});
}
export async function alerts(p: Prefs, key: string | null) {
  if (Platform.OS === "web") await webAlerts(p, key);
  else {
    if (!projectId) throw Error("Push requires a configured EAS project.");
    const N = await import("expo-notifications");
    if (Platform.OS === "android" && p.enabled)
      await N.setNotificationChannelAsync("regime", {
        name: "Regime changes",
        importance: N.AndroidImportance.HIGH,
      });
    if (p.enabled && !(await N.requestPermissionsAsync()).granted)
      throw Error("Allow notifications in system settings.");
    const token = (await N.getExpoPushTokenAsync({ projectId })).data;
    await api("alerts", { ...p, token });
  }
  await AsyncStorage.setItem("prefs", JSON.stringify(p));
}
export async function loadPrefs(): Promise<Prefs> {
  const prefs = {
    ...defaults,
    ...JSON.parse((await AsyncStorage.getItem("prefs")) || "{}"),
  };
  if (prefs.enabled && Platform.OS === "web" && "serviceWorker" in navigator) {
    const reg = await navigator.serviceWorker.getRegistration();
    if (
      reg?.active &&
      (!reg.pushManager || !(await reg.pushManager.getSubscription()))
    )
      prefs.enabled = false;
  }
  return prefs;
}

export function watchNotifications(open: () => void) {
  if (Platform.OS === "web") {
    const onMessage = (event: MessageEvent) => {
      if (event.data?.screen === "alerts") open();
    };
    navigator.serviceWorker?.addEventListener("message", onMessage);
    if (window.location.hash === "#alerts") {
      open();
      window.history.replaceState(null, "", window.location.pathname);
    }
    return () =>
      navigator.serviceWorker?.removeEventListener("message", onMessage);
  }
  if (!projectId) return () => {};
  let done = false,
    remove: (() => void) | undefined;
  void import("expo-notifications")
    .then((N) => {
      if (done) return;
      N.setNotificationHandler({
        handleNotification: async () => ({
          shouldShowBanner: true,
          shouldShowList: true,
          shouldPlaySound: true,
          shouldSetBadge: false,
        }),
      });
      const handle = (
        r: import("expo-notifications").NotificationResponse | null,
      ) => {
        if (
          !done &&
          r?.notification.request.content.data?.screen === "alerts"
        ) {
          open();
          void N.clearLastNotificationResponseAsync().catch(() => {});
        }
      };
      const listener = N.addNotificationResponseReceivedListener(handle);
      remove = () => listener.remove();
      void N.getLastNotificationResponseAsync()
        .then(handle)
        .catch(() => {});
    })
    .catch(() => {});
  return () => {
    done = true;
    remove?.();
  };
}
