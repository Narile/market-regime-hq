import React from "react";
import { View, Pressable, Text } from "react-native";
import { Feather } from "@expo/vector-icons";
import { C } from "./model";
import { archive } from "./offline";

export const areas = ["Overview", "Macro", "Core", "Volatility"] as const;
const tabs = ["activity", "shield", "trending-up", "bar-chart-2"] as const;
export function Navigation({
  current,
  jump,
  simulate,
  sim,
}: {
  current: number;
  jump: (i: number) => void;
  simulate: () => void;
  sim: boolean;
}) {
  return (
    <View
      style={{
        borderTopWidth: 1,
        borderColor: C.line,
        backgroundColor: "#0c1423",
        paddingTop: 5,
        paddingBottom: 3,
        flexDirection: "row",
        justifyContent: "space-around",
      }}
    >
      {[...areas, archive ? "Scenarios" : "Simulator"].map((label, i) => {
        const color =
          i === 4
            ? sim
              ? C.amber
              : C.cyan
            : current === i
              ? "#24d8ac"
              : C.sub;
        return (
          <Pressable
            key={label}
            accessibilityLabel={label}
            accessibilityRole="button"
            accessibilityState={{ selected: i === 4 ? sim : current === i }}
            onPress={i === 4 ? simulate : () => jump(i)}
            style={({ pressed }) => ({
              opacity: pressed ? 0.6 : 1,
              flex: 1,
              minHeight: 50,
              alignItems: "center",
              justifyContent: "center",
              gap: 5,
            })}
          >
            <Feather
              name={i === 4 ? "sliders" : tabs[i]}
              size={19}
              color={color}
            />
            <Text style={{ fontWeight: "600", color, fontSize: 11 }}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
