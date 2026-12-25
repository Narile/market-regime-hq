import React from "react";
import Svg, { Path } from "react-native-svg";

// Embed the strokes in the app shell. No font loading or network dependency.
const strokes = {
  activity: "M2 12h5l3-9 4 18 3-9h5",
  "trending-up": "M2 18l7-7 4 4 9-10M15 5h7v7",
  "bar-chart-2": "M5 20v-7m7 7V4m7 16V9",
  shield: "M12 2l9 3v6c0 5-4 8-9 11-5-3-9-6-9-11V5Z",
  sliders: "M3 4h4m0-2v4m0-2h14M3 12h14m0-2v4m0-2h4M3 20h7m0-2v4m0-2h11",
  copy: "M9 9h12v12H9zM15 6V3H3v12h3",
  "refresh-cw":
    "M21 4v6h-6M3 20v-6h6M21 10a9.2 9.2 0 0 0-17-2m-1 6a9.2 9.2 0 0 0 17 2",
  "pie-chart": "M10 3a9 9 0 1 0 11 11H10zM14 2v8h8a9 9 0 0 0-8-8Z",
  grid: "M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z",
  lock: "M5 10h14v11H5zM8 10V6a4 4 0 0 1 8 0v4m-4 4v3",
  download: "M12 2v13m-5-5 5 5 5-5M3 15v6h18v-6",
  share: "M12 15V2M7 7l5-5 5 5M6 10H3v11h18V10h-3",
  x: "M5 5l14 14M5 19 19 5",
  plus: "M4 12h16m-8-8v16",
  minus: "M4 12h16",
  "chevron-left": "M15 5l-7 7 7 7",
  "chevron-right": "M9 5l7 7-7 7",
  "message-square": "M3 4h18v13H9l-6 5z",
  send: "M22 2 9 15M22 2l-8 20-5-7-7-5Z",
  "check-circle": "M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0M7 12l3 3 7-7",
  bell: "M3 17h18q-3-2-3-8a6 6 0 0 0-12 0q0 6-3 8M10 21q2 2 4 0",
  "bell-off": "M2 2l20 20M6 7q0 7-3 10h14M10 3a6 6 0 0 1 8 6l1 4M10 21q2 2 4 0",
  settings:
    "M10 2h4l1 3 3-1 3 3-1 3 2 1v3l-3 1 1 3-3 3-3-1-1 2h-3l-1-3-3 1-3-3 1-3-2-1v-3l3-1-1-3 3-3 2 1ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0",
};
export function Feather({
  name,
  color,
  size,
}: {
  name: keyof typeof strokes;
  color: string;
  size: number;
}) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      accessible={false}
      pointerEvents="none"
    >
      <Path
        d={strokes[name]}
        stroke={color}
        fill="none"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
