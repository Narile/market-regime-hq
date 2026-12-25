import type { Inputs, Snapshot, ChartData, Result, Mode } from "./model";
import { Platform } from "react-native";
type Pack = {
  snapshots: Record<Mode, Snapshot>;
  charts: Record<string, ChartData>;
  presets: Record<Mode, { inputs: Inputs; result: Result }[]>;
};
declare global {
  interface Window {
    __HQ_ARCHIVE__?: Pack;
  }
}
export const archive =
  Platform.OS === "web" && typeof window !== "undefined"
    ? window.__HQ_ARCHIVE__
    : undefined;
export function readArchive(pack: Pack, path: string, body?: object) {
  if (path.startsWith("snapshot?mode="))
    return pack.snapshots[path.split("=")[1] as Mode];
  if (path.startsWith("chart/")) return pack.charts[path.slice(6)];
  if (path === "simulate" && body) {
    const input = body as Inputs;
    const match = pack.presets[input.mode as Mode].find((p) =>
      (Object.keys(p.inputs) as (keyof Inputs)[]).every(
        (key) => p.inputs[key] === input[key],
      ),
    );
    if (match) return match.result;
  }
  throw new Error("This offline copy supports saved scenarios only.");
}
