// Inline the paths at build time. The adjacent text remains the accessible name.
const paths = {
  print: "M4 5V1.75h8V5M4 11H2.5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h11a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H12M4 9h8v5H4zM12 7h.3",
  live: "M1 8h3l2-5 3.5 10L12 8h3",
  history: "M1.75 2.5v4h4M2 6.4a6.1 6.1 0 1 1 .8 5M8 4.75V8l2.3 1.5",
  stress: "M8 1.5 14 4v3.5c0 3-2.8 5.6-6 7-3.2-1.4-6-4-6-7V4zM5 6.75l2 2 1.8-1.8L11 9.2",
  alerts: "M2 11.5h12l-1.5-2.4V6.5a4.5 4.5 0 0 0-9 0v2.6zM6.6 14a2 2 0 0 0 2.8 0",
  settings: "M1.5 4.5H4m3.5 0h7M1.5 11.5h7m3.5 0h2.5M4 4.5a1.75 1.75 0 1 0 3.5 0 1.75 1.75 0 1 0-3.5 0M8.5 11.5a1.75 1.75 0 1 0 3.5 0 1.75 1.75 0 1 0-3.5 0",
  copy: "M4 10H2V2h8v2M5.5 5.5h8.5V14H5.5z",
  memo: "M3 2h10v12H3zM5.75 5h4.5M5.75 8h4.5M5.75 11H8",
  simulator: "M5.5 1.75h5M6.5 2v4L2.6 12.4a1.2 1.2 0 0 0 1 1.85h8.8a1.2 1.2 0 0 0 1-1.85L9.5 6V2M5 9h6",
  audit: "M3 1.5h6.5L13 5v9.5H3zM9 2v3.5h3.5M5.5 9.5l1.75 1.75 3.25-3.5",
  refresh: "M14 2v4h-4m-8 8v-4h4M14 6A6.2 6.2 0 0 0 2.5 5M2 10a6.2 6.2 0 0 0 11.5 1",
};

export function dockIcon(_, name) {
  if (!Object.hasOwn(paths, name)) throw Error("Unknown dock icon " + name);
  return `<svg class="dock-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
}
