import React from "react";
import { Animated } from "react-native";
beforeAll(() => {
  jest.spyOn(Animated, "timing").mockImplementation(() => ({
    start: jest.fn(),
    stop: jest.fn(),
    reset: jest.fn(),
  }));
});
import {
  render,
  fireEvent,
  waitFor,
  screen,
} from "@testing-library/react-native";
import { baseline } from "./model";
import App from "./App";
import Dashboard from "./Dashboard";
import { Simulator, Details } from "./Sheets";
jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => {}),
}));
jest.mock("expo-screen-capture", () => ({
  enableAppSwitcherProtectionAsync: jest.fn(async () => {}),
  disableAppSwitcherProtectionAsync: jest.fn(async () => {}),
  preventScreenCaptureAsync: jest.fn(async () => {}),
  allowScreenCaptureAsync: jest.fn(async () => {}),
}));
jest.mock("expo-local-authentication", () => ({
  authenticateAsync: jest.fn(async () => ({ success: true })),
  isEnrolledAsync: jest.fn(async () => true),
  hasHardwareAsync: jest.fn(async () => true),
}));
jest.mock("@expo/vector-icons", () => ({ Feather: () => null }));
jest.mock(
  "react-native-safe-area-context",
  () => require("react-native-safe-area-context/jest/mock").default,
);
beforeEach(() => {
  global.fetch = jest.fn(async (url: string) => ({
    ok: true,
    json: async () =>
      url.endsWith("/simulate")
        ? {
            ...baseline.result,
            score: 62,
            t65_stress_warning: true,
            macro_veto: false,
            stance: "Transitional — 1/2 Core + Rate Headwind",
          }
        : baseline,
  })) as any;
});
jest.setTimeout(20000);
test("dashboard loads and simulator edits are isolated", async () => {
  render(<App />);
  await screen.findByText(
    "Constructive — Near Full Risk-On",
    {},
    { timeout: 10000 },
  );
  fireEvent.press(screen.getByLabelText("Simulator"));
  fireEvent.press(screen.getByText("10Y Rate-Stress Warning"));
  await waitFor(() =>
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining("/api/simulate"),
      expect.objectContaining({ body: expect.stringContaining('"t65":91.5') }),
    ),
  );
  await screen.findAllByText("Transitional — 1/2 Core + Rate Headwind");
  expect(screen.getAllByText("Reset to live")).toHaveLength(1);
  fireEvent.press(screen.getByText("Reset to live"));
  expect(screen.queryByText("What-if simulator")).toBeNull();
  expect(baseline.inputs.t65).toEqual(38.3);
});
test("Feedback from the dashboard includes only the selected fields, clears safely on success", async () => {
  Object.defineProperty(globalThis, "crypto", {
    value: { randomUUID: () => "5518c269-5415-4d04-902c-0709d96100ae" },
    configurable: true,
  });
  render(<App />);
  fireEvent.press(await screen.findByLabelText("Feedback"));
  expect(screen.queryByText("Reports & downloads")).toBeNull();
  fireEvent.press(screen.getByText("Send feedback"));
  await screen.findByText("Add a few words before sending.");
  fireEvent.press(screen.getByText("Numbers"));
  fireEvent.changeText(
    screen.getByLabelText("Your feedback"),
    "Check the baseline",
  );
  (global.fetch as jest.Mock).mockResolvedValueOnce({
    ok: true,
    json: async () => ({ ok: true }),
  });
  fireEvent.press(screen.getByText("Send feedback"));
  await screen.findByText("Thanks for your feedback");
  const last = (global.fetch as jest.Mock).mock.calls.at(-1);
  expect(last[0]).toMatch(/api\/feedback$/);
  expect(JSON.parse(last[1].body)).toEqual({
    category: "Numbers",
    id: "5518c269-5415-4d04-902c-0709d96100ae",
    day: "2026-12-24",
    mode: "base",
    score: 75,
    simulation: false,
    message: "Check the baseline",
  });
  fireEvent.press(screen.getByText("Back to dashboard"));
  expect(screen.queryByText("Thanks for your feedback")).toBeNull();
});
test("Settings share the public site without exposing project files", async () => {
  render(<App />);
  fireEvent.press(await screen.findByLabelText("Settings"));
  expect(screen.getByText("Share app link")).toBeTruthy();
  expect(screen.queryByText("Reports & downloads")).toBeNull();
});
