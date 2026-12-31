// Offline review only. No vendor requests, calendar mutation or settlement writes.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const read = path => readFileSync(path, "utf8");
const sessions = JSON.parse(read("seed/sessions.json")).map(s => s[0]);
const index = new Map(sessions.map((d,i) => [d,i]));
const { calendars, parse, windowFor } = Function("indexByDay", "ensure",
  read("worker/providers.js") + "\nreturn {calendars: issuerCalendars, parse: parseIssuerDates, windowFor: issuerWindow}"
)(index, assert.ok);
const dir = process.argv[2];
const inspect = process.argv[3] === "--candidate";
assert(dir, "Supply the local capture directory (calendar, HYG and LQD, each with .timestamp)");
const pdf = join(dir,"calendar");
const page = execFileSync("pdftotext",["-layout","-f","2","-l","2",pdf,"-"],{encoding:"utf8"});
const start = page.indexOf("MONTHLY DISTRIBUTION");
assert(start > 0);
const end = page.indexOf("MONTHLY DISTRIBUTION",start+1);
assert(end > start, "Unexpected table boundaries. Review the issuer PDF manually.");
const table = page.slice(start,end);
assert.match(table,/Potential Income\s+Distribution for[\s\S]*Excise Purposes/);
const cols = heading => table.split("\n").filter(l => l.trim().startsWith(heading+":"))
  .map(line => line.split(":")[1].trim().split(/\s+/).map(raw => {
    assert.match(raw,/^\d{1,2}-[A-Z][a-z]{2}-\d{2}$/);
    const [d,m,y] = raw.split("-");
    const iso = new Date(d+" "+m+" 20"+y+" 00:00 GMT").toISOString().slice(0,10);
    assert(index.has(iso), "Invalid exchange date "+iso);
    return iso;
  }));
const declared = cols("DECLARATION DATE"), ex = cols("EX-DATE/RECORD DATE"), paid = cols("PAY DATE");
assert.equal(ex.length,3);
const required=[], contingent=[];
for (const [year, dates] of ex.entries()) {
  assert.equal(dates.length, year < 2 ? 13 : 6);
  assert.equal(dates.length,declared[year].length);
  assert.equal(dates.length,paid[year].length);
  dates.forEach((d,i) => {
    assert(declared[year][i] < d && d < paid[year][i]);
    if (i) assert(dates[i-1] < d);
    (i === 12 ? contingent : required).push(d);
  });
}
const schedule = {version:page.split("\n")[0].trim(),sha256:sha(readFileSync(pdf)),
  retrievedAt:read(pdf+".timestamp").trim(),required,contingent};
const day = schedule.retrievedAt.slice(0,10), i = index.get(day);
assert(i >= 63, "Use the session's dated capture.");
const capture = {schedule, funds:{}};
for (const symbol of ["HYG","LQD"]) {
  assert.match(table,new RegExp("\\b"+symbol+"\\s+iShares iBoxx"));
  const c = calendars[symbol], file = join(dir,symbol), html = readFileSync(file);
  const rows = parse(symbol, html.toString(), true), start = sessions[i-63];
  const actual = Object.fromEntries(Object.entries(rows).filter(([d]) => d > start && d <= day));
  const dates = Object.keys(actual);
  assert(rows.navDay === day || rows.navDay === sessions[i-1]);
  assert(required.filter(d => d > start && d <= day).every(d => dates.includes(d)));
  assert(dates.every(d => required.includes(d) || contingent.includes(d)));
  const retrievedAt = read(file+".timestamp").trim();
  assert.equal(retrievedAt.slice(0,10),day);
  capture.funds[symbol] = {source:c.fund, sha256:sha(html), retrievedAt, navDay:rows.navDay, actual};
  if (!inspect) {
    assert.equal(schedule.sha256, c.sha256);
    assert.equal(schedule.retrievedAt, c.retrievedAt);
    assert.deepEqual(c.required,required);
    assert.deepEqual(c.contingent,contingent);
    const plan = windowFor(symbol, day, start);
    assert.equal(plan.nextDue,required.find(d => d > day));
    assert(c.warnFrom < c.reviewThrough && c.reviewThrough <= c.validThrough);
    console.log(symbol,rows.navDay,actual,"Next ex-date",plan.nextDue, "Renew by",c.reviewThrough);
  }
}
if (inspect) console.log(JSON.stringify(capture,null,2));
else {
  assert.deepEqual(capture,JSON.parse(read("evidence/issuer-calendar-source.json")));
  console.log("Pinned issuer schedule and both fund disclosures reconciled.");
}
