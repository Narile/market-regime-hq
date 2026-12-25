import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  cpSync,
  readdirSync,
} from "node:fs";
import { createHash } from "node:crypto";
const read = (p) => readFileSync(p, "utf8");
const manifest = JSON.parse(read(".openai/hosting.json"));
if (!manifest.project_id || manifest.d1 !== "DB")
  throw Error("Missing hosting configuration");
const root = "client";
const files = {
  "/files/": ["text/html; charset=utf-8", read("report.html"), false],
};
function add(path, type, binary = false) {
  const data = readFileSync(root + path);
  files[path] = [type, data.toString(binary ? "base64" : "utf8"), binary];
}
const js = "text/javascript; charset=utf-8",
  png = "image/png";
let html = read(root + "/index.html");
const entry = html.match(/script src="([^"]+)"/)[1];
add(entry, js);
for (const path of readdirSync(root + "/_expo/static/js/web"))
  if (path.startsWith("index-") && path.endsWith(".js"))
    add("/_expo/static/js/web/" + path, js);
for (const rel of readdirSync(root + "/assets", { recursive: true })) {
  if (!/\/(Feather\..*\.ttf|hq-180\..*\.png)$/.test("/" + rel)) continue;
  add("/assets/" + rel, rel.endsWith("png") ? png : "font/ttf", true);
}
for (const n of [180, 192, 512]) add("/hq-" + n + ".png", png, true);
add("/manifest.webmanifest", "application/manifest+json");
html = html
  .replace("initial-scale=1,", "initial-scale=1, viewport-fit=cover,")
  .replace(
    "<title>Market Regime HQ</title>",
    `<title>Market Regime HQ · v4.3</title>
<meta name="description" content="Explore the market regime score, charts and scenarios. Daily regimes and locked market readings.">
<meta name="robots" content="noindex,nofollow">
<meta name="theme-color" content="#070B14">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="Regime HQ">
<meta name="format-detection" content="telephone=no">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="apple-touch-icon" sizes="180x180" href="/hq-180.png">
<link rel="icon" type="image/png" href="/hq-192.png">
<style>html,body,#root{background:#070B14;overscroll-behavior-y:contain;color-scheme:dark;-webkit-text-size-adjust:100%}@supports(height:100dvh){body,#root{height:100dvh}}:focus-visible{outline:2px solid #38bdf8;outline-offset:3px}[data-testid="hq-sheet"],[data-testid="hq-sheet"] *{scrollbar-width:thin;scrollbar-color:#334155 transparent}
[data-testid="hq-sheet"] ::-webkit-scrollbar{width:6px;height:6px}
[data-testid="hq-sheet"] ::-webkit-scrollbar-track{background:transparent}
[data-testid="hq-sheet"] ::-webkit-scrollbar-thumb{background:#334155;border-radius:8px}
button.hq-compression:focus-visible{outline:3px solid #38bdf8;outline-offset:3px}
button.hq-compression:hover{background-color:#20344b!important}</style>`,
  )
  .replace(
    "</body>",
    '<script>if("serviceWorker" in navigator){addEventListener("load",()=>navigator.serviceWorker.register("/beta-sw.js").catch(()=>{}))}</script></body>',
  );
files["/"] = ["text/html; charset=utf-8", html, false];
const ver = createHash("sha256").update(html).digest("hex").slice(0, 12);
files["/beta-sw.js"] = [
  js,
  `const version="regime-web-${ver}",paths=${JSON.stringify(Object.keys(files).filter((p) => !p.startsWith("/files/")))};
self.addEventListener('install',e=>e.waitUntil((async()=>{const c=await caches.open(version);await c.addAll(paths);await self.skipWaiting()})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const n of await caches.keys())if(n.startsWith("regime-web-")&&n!==version)await caches.delete(n);await self.clients.claim()})()));
self.addEventListener('fetch',e=>{const url=new URL(e.request.url);if(e.request.method==='GET'&&url.origin===location.origin&&!url.search&&paths.includes(url.pathname))e.respondWith(fetch(e.request).catch(()=>caches.match(e.request)))})`,
  false,
];
files["/robots.txt"] = ["text/plain", "User-agent: *\nDisallow: /", false];
const code =
  "const publicFiles=" +
  JSON.stringify(files) +
  ";\nconst initial=" +
  read("seed/close.json") +
  ", charts=" +
  read("seed/charts.json") +
  ",sessions=" +
  read("seed/sessions.json") +
  ";\n" +
  ["model", "market", "providers", "operations", "service"]
    .map((x) => read("worker/" + x + ".js"))
    .join("\n");
mkdirSync("dist/server", { recursive: true });
mkdirSync("dist/.openai", { recursive: true });
cpSync(".openai/hosting.json", "dist/.openai/hosting.json");
cpSync("drizzle", "dist/drizzle", { recursive: true });
writeFileSync("dist/server/index.js", code);
console.log(
  "Bundled",
  Object.keys(files).length,
  "public assets, size",
  Buffer.byteLength(code),
);
