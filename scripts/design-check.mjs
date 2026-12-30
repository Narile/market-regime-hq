// npm run design:check. Runs inside release:prepare, needs no browser.
// New screens come from hqParts, so a feature should add no class names, badge
// styles, shadows or fixed colors of its own. Existing ones are on record in
// evidence/design-parts.json. The record may shrink freely and must not grow.
// After the owner approves a new part: node scripts/design-check.mjs --accept
import { readFileSync, readdirSync, writeFileSync } from "node:fs";

const file = "evidence/design-parts.json", root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const sources = readdirSync(new URL("app/", root)).filter((f) => /\.(js|css|html)$/.test(f)).sort();
const rules = {
  uppercase: [/text-transform:\s*uppercase/g, "Write headings and labels in sentence case."],
  shadow: [/box-shadow:(?!\s*(none|inset))/g, "Use rows with a line under them, not raised cards."],
  color: [/#[0-9a-f]{3,8}\b(?=\s*[;,)}!])/gi, "Use the theme tokens, such as var(--text-primary), so all four themes work."],
  inline: [/\bstyle="(?!width:|--)/g, "Use a part from app/parts.js instead of inline styles."],
};
const classes = new Set(), counts = {};
for (const name of sources) {
  const text = read("app/" + name);
  for (const [, list] of text.matchAll(/\bclass(?:Name)?\s*=\s*\\?["']([\w\- ]+)/g)) for (const c of list.split(/\s+/)) if (c) classes.add(c);
  if (name.endsWith(".css")) for (const [, c] of text.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/\.([a-z][\w-]*)(?=[^{}]*\{)/gi)) classes.add(c);
  counts[name] = Object.fromEntries(Object.entries(rules).map(([k, [find]]) => [k, (name.endsWith(".js") && k !== "inline" ? "" : text).match(find)?.length || 0]).filter(([, n]) => n));
}
if (process.argv.includes("--accept")) {
  writeFileSync(new URL(file, root), JSON.stringify({ note: "Written by scripts/design-check.mjs --accept. Needs the owner's approval to grow.", classes: [...classes].sort(), counts }, null, 1) + "\n");
  console.log("Design record written:", classes.size, "class names");
  process.exit();
}
const known = JSON.parse(read(file)), had = new Set(known.classes), wrong = [];
const fresh = [...classes].filter((c) => !had.has(c));
if (fresh.length) wrong.push("New class names: " + fresh.join(", ") + ". Build this from hqParts in app/parts.js.");
for (const [name, found] of Object.entries(counts))
  for (const [k, n] of Object.entries(found))
    if (n > (known.counts[name]?.[k] || 0)) wrong.push("app/" + name + ": " + k + " used " + n + " times, " + (known.counts[name]?.[k] || 0) + " on record. " + rules[k][1]);
// Every part is explained in the guide, so nobody has to rebuild one.
const guide = read("docs/DESIGN.md"), body = read("app/parts.js").split("  return {")[1];
for (const [, name] of body.matchAll(/^ {4}([a-z]\w*)(?=:|\(node)/gim)) if (!guide.includes("`" + name)) wrong.push("docs/DESIGN.md does not explain hqParts." + name + ".");
if (wrong.length) {
  console.error("Design check failed.\n- " + wrong.join("\n- ") + "\nRead docs/DESIGN.md. Do not run --accept to get past this without the owner's approval.");
  process.exit(1);
}
console.log("Design check passed ·", classes.size, "class names, none new");
