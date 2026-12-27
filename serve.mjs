// Local preview uses a separate database. It cannot write to the hosted ledger.
import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import handler from "./dist/server/index.js";
import { adapter } from "./sqlite.mjs";
const { uiVersion } = JSON.parse(readFileSync("seed/spec.json", "utf8"));
const portFlag = process.argv.indexOf("--port");
const port = Number(
  portFlag >= 0 ? process.argv[portFlag + 1] : process.env.PORT || 8787,
);
const db = new DatabaseSync(process.env.HQ_LOCAL_DB || ".local.sqlite.shadow600");
db.exec("CREATE TABLE IF NOT EXISTS applied(name TEXT PRIMARY KEY)");
for (const file of readdirSync("drizzle")
  .filter((x) => x.endsWith(".sql"))
  .sort()) {
  if (db.prepare("SELECT 1 FROM applied WHERE name=?").get(file)) continue;
  db.exec("BEGIN");
  db.exec(readFileSync("drizzle/" + file, "utf8"));
  db.prepare("INSERT INTO applied VALUES(?)").run(file);
  db.exec("COMMIT");
}
const env = {
  DB: adapter(db),
  TIINGO_API_KEY: process.env.TIINGO_API_KEY,
  FRED_API_KEY: process.env.FRED_API_KEY,
};
createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://127.0.0.1:" + port);
    if (
      url.pathname === "/files/Market-Regime-HQ-v4.6.6.zip" &&
      process.env.HQ_DOWNLOAD &&
      existsSync(process.env.HQ_DOWNLOAD)
    ) {
      res.writeHead(200, {
        "Content-Type": "application/zip",
        "Content-Disposition":
          'attachment; filename="Market-Regime-HQ-v4.6.6.zip"',
        "Cache-Control": "private,no-store",
      });
      return res.end(readFileSync(process.env.HQ_DOWNLOAD));
    }
    let body = "";
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 8192) {
        res.writeHead(413);
        return res.end();
      }
    }
    if (
      req.method === "POST" &&
      (!req.headers.origin ||
        new URL(req.headers.origin).host !== req.headers.host)
    ) {
      res.writeHead(403);
      return res.end();
    }
    const r = await handler.fetch(
      new Request(url, {
        method: req.method,
        body: body || undefined,
        headers: {
          Origin: url.origin,
          // Reproduce the hosted view guard without forwarding other cookies.
          Cookie: (req.headers.cookie || "")
            .split(/;\s*/)
            .filter((entry) => /^hq_view_mode=(client|quant)$/.test(entry))
            .join("; "),
          "content-type": req.headers["content-type"] || "text/plain",
        },
      }),
      env,
      {},
    );
    res.writeHead(r.status, Object.fromEntries(r.headers));
    if (url.pathname === "/files/" && process.env.HQ_DOWNLOAD)
      return res.end(
        (await r.text()).replace(
          "</h1>",
          '</h1><a class="action" href="/files/Market-Regime-HQ-v4.6.6.zip">Download v4.6.6 source ZIP</a>',
        ),
      );
    res.end(Buffer.from(await r.arrayBuffer()));
  } catch {
    res.writeHead(500);
    res.end("Preview unavailable");
  }
}).listen(port, process.env.HQ_BIND || "127.0.0.1", () =>
  console.log("Market Regime HQ " + uiVersion + " · port " + port),
);
