import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (file) => readFileSync(file, "utf8");
const research = JSON.parse(read("app/research.json"));
const render = Function(
  "research",
  "const current={result:{calPts:10}}, breadth=null, governing=()=>true, esc=String;\n" +
    read("app/tearsheets.js") + "\n" + read("app/quick-view.js") +
    "\nreturn key => tearSheet(key) + quickView(key)",
)(research);
const stale = /7\.31 pp|−?406 bp|6\.33%|20\.94%|25\.4%|31\.5%|3\.5 days\/yr|19\.4\b|21\/21 offsets|2022–23|Negative before trading costs|lost money over 98 years/;

test("Research cards use the corrected studies in both summary and quick view", () => {
  const required = {
    share: ["-19.0%", "-26.7%", "3.41", "3.40", "19.3", "−18.23%", "$369,558"],
    trend: ["-19.0%", "-24.8%", "-55.2%", "-26.7%", "p = 0.43 vs. Month-End"],
    credit: ["3.41", "3.40", "19.3"],
    move: ["+3.5 to +5.8 pp", "76 days in 2022 and 0 in 2023"],
    calendar: ["+1.2 to +1.4 pp/yr", "0%"],
    gate: ["−325 bps/yr", "7.05%", "-17.3%"],
  };
  for (const [key, values] of Object.entries(required)) {
    const content = render(key);
    assert.doesNotMatch(content, stale);
    for (const value of values) assert(content.includes(value), key + " missing " + value);
  }
});

test("Research CSV includes the corrected values and keeps the two cash conventions distinct", async () => {
  const { default: worker } = await import("../dist/server/index.js");
  const response = await worker.fetch(new Request("https://hq.local/files/research-v2.14.csv"), {}, {});
  assert.equal(response.status, 200);
  const csv = await response.text();
  assert.doesNotMatch(csv, stale);
  for (const value of [
    "-19.0%", "-26.7%", "3.41", "3.40", "19.3", "BIL", "^IRX", "37 bps",
    "+3.5 to +5.8 pp", "76 days in 2022 and 0 in 2023", "+1.2 to +1.4 pp/yr",
    "−325 bps/yr", "7.05%", "-17.3%",
  ]) assert(csv.includes(value), "Missing from research download: " + value);
  for (const row of csv.trim().split("\r\n")) assert.match(row, /^"(?:[^"]|"")*"(?:,"(?:[^"]|"")*"){3}$/);
  const methodology = read("app/methodology.html");
  assert.match(methodology, /<h2>Historical stress test<\/h2>/);
  assert.match(methodology, /research review/);
});
