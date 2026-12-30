// Exercise real install metadata and the startup code, without any vendor calls.
const assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");
const { readFileSync } = require("node:fs");
const boot = readFileSync("app/view-init.js", "utf8");
const home = "/?mode=quant&today=home";
const standard = "/manifest.webmanifest";
const installed = "/new-home.webmanifest";

function launch(path, { ios = false, standalone = false, saved, mode, blocked } = {}) {
  const dom = new JSDOM('<link rel="manifest" href="/manifest.webmanifest">', {
    url: "https://hq.test" + path, runScripts: "outside-only",
  });
  const w = dom.window;
  try {
    Object.defineProperty(w.navigator, "standalone", { value: ios });
    w.matchMedia = media => ({ matches: standalone && media === "(display-mode: standalone)" });
    const key = "hq_standalone_today";
    if (mode) w.localStorage.setItem("hq_view_mode", mode);
    if (saved) w.localStorage.setItem(key, saved);
    if (blocked) Object.defineProperty(w, "localStorage", { get() { throw Error("blocked"); } });
    w.eval(boot);
    w.syncHqLinks();
    return {
      href: w.location.pathname + w.location.search + w.location.hash,
      manifest: w.document.querySelector("link").getAttribute("href"),
      saved: blocked ? undefined : w.localStorage.getItem(key),
    };
  } finally { w.close(); }
}

(async () => {
  const { get, db } = await require("./ui-fixture.cjs")();
  try {
    const manifest = async (path, expected) => {
      const html = await (await get(path, "quant")).text();
      const links = [...html.matchAll(/<link rel="manifest" href="([^"]+)"/g)];
      assert.deepEqual(links.map(x=>x[1]), [expected]);
      const res = await get(expected, "quant");
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("content-type"), "application/manifest+json");
      return res.json();
    };
    const original = await manifest("/", standard);
    assert.equal(original.start_url, "/");
    for (const p of ["/?mode=quant", "/?mode=client&today=a", "/?mode=quant&today=a"])
      assert.deepEqual(await manifest(p, standard), original);
    const plain = "/?mode=client", guide = "/guide.webmanifest";
    for (const p of [plain, "/?mode=guide", "/?mode=client&today=home"])
      assert.deepEqual(await manifest(p, guide), { ...original, start_url: plain, id: plain });
    assert.equal(launch(plain, { ios:true }).manifest, guide);
    assert.equal(launch("/?mode=guide#today/why").href, "/?mode=client#today/why");
    const selected = await manifest(home + "&theme=daylight&model=low-turnover&date=2026-11-30", installed);
    assert.deepEqual(selected, { ...original, start_url: home, id: home });
    assert.deepEqual(await manifest(selected.start_url, installed), selected);
    assert.match(await (await get("/beta-sw.js", "quant")).text(), /"\/new-home\.webmanifest"/);
    assert.equal(launch(home, { ios:true, blocked:true }).manifest, installed);
    for (const env of [{ ios:true }, { standalone:true }]) {
      assert.equal(launch("/", env).manifest, standard);
      const saved = launch(home, env).saved;
      assert.equal(saved, "home");
      assert.deepEqual(launch("/#signals", { ...env, saved }), { href:"/?today=home#signals", saved, manifest:installed });
      assert.equal(launch("/", { ...env, saved, mode:"client" }).manifest, guide);
      assert.equal(launch("/?mode=client&today=home", { ...env, saved }).manifest, guide);
      assert.equal(launch("/?today=a", { ...env, saved }).saved, null);
      assert.equal(launch("/history", { ...env, saved }).href, "/history");
    }
    assert.equal(launch("/", { saved:"home" }).manifest, standard);
    assert.equal(launch(home).saved, null);
    console.log("PASS install URLs, isolated storage, old icons, explicit opt-out, Guide and browser defaults");
  } finally { db.close(); }
})().catch(err=>{ console.error(err); process.exitCode=1; });
