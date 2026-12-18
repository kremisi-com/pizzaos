import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";

const landing = "apps/landing/src/features/showcase/";
const demo = /^apps\/(admin|client)\/src\/composition\/demo-banner\.module\.css$/;
const editorialDoc = /^(?:\.agents\/product-definition\/flows\/landing-cms\.md|apps\/landing\/src\/features\/showcase\/README\.md)$/;

function validPriorities(source) {
  const groups = JSON.parse(source);
  return Array.isArray(groups) && groups.length === 5 && groups.every(group =>
    Array.isArray(group) && group.length <= 100 && group.every(id => typeof id === "string" && /^[a-z0-9_-]{1,60}$/i.test(id)))
    && new Set(groups.flat()).size === groups.flat().length;
}

const fixture = "tests/e2e/landing-expected.json";
function expectedValues(before, source, paths) {
  const prior = JSON.parse(before);
  const next = JSON.parse(source);
  const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  return equal(Object.keys(next).sort(), ["bottom", "delays", "orders", "right"]) &&
    [next.bottom, next.right].every(n => Number.isInteger(n) && n >= 0 && n <= 120) &&
    Array.isArray(next.delays) && next.delays.length === 7 &&
    next.delays.every(n => Number.isInteger(n) && n >= 0 && n <= 3000) &&
    (paths.includes(landing + "showcase.css") ||
      (prior.bottom === next.bottom && prior.right === next.right && equal(prior.delays, next.delays))) &&
    Array.isArray(next.orders) && next.orders.length === 4 && new Set(next.orders).size === 4 &&
    next.orders.every(title => typeof title === "string" && title.trim().length >= 5 && title.length <= 250) &&
    (paths.includes(landing + "comparison-priorities.json") || equal(prior.orders, next.orders));
}

// No selector, rule, import, URL or new declaration may enter the short path.
function isolatedStyles(before, source, banner) {
  const original = before.split("\n");
  const next = source.split("\n");
  if (original.length !== next.length || source === before) return false;
  const start = original.indexOf(".banner {");
  const end = original.indexOf("}", start + 1);
  const decoration = /^\s*(?:(?:gap|padding|border-radius|font-size):\s*(?:[0-9]|[12][0-9]|3[0-2])px(?: (?:[0-9]|[12][0-9]|3[0-2])px)?|(?:background|color):\s*var\(--pizzaos-color-[a-z-]+\));\s*$/;
  const visual = /^\s*(?:(?:margin|padding|gap|bottom|right|left|top|border-radius|font-size)(?:-(?:top|bottom|right|left))?:\s*(?:-?\d{1,3}(?:px|rem|em|%)|0)(?: (?:\d{1,3}px|0|auto)){0,3}|(?:bottom|right|padding-bottom):\s*calc\(\d{1,3}px \+ env\(safe-area-inset-(?:bottom|right)\)\)|(?:color|background(?:-color)?|border-color):\s*(?:#[a-f0-9]{3,8}|var\(--[a-z0-9-]+\))|animation:\s*hero(?:Visual|Copy)In \d{1,4}ms var\(--ease\) \d{1,4}ms both);\s*$/i;
  const allowed = banner ? decoration : visual;
  return original.every((line, i) => line === next[i] ||
    ((!banner || (start >= 0 && i > start && i < end)) &&
      allowed.test(line) && allowed.test(next[i]) && line.split(":")[0] === next[i].split(":")[0]));
}

export function classify(entries) {
  const apps = new Set();
  for (const { path, oldMode, mode, status, before, source } of entries) {
    if (mode !== "100644" || oldMode !== mode || status !== "M") return "full";
    if (editorialDoc.test(path)) continue;
    if (path === fixture && expectedValues(before, source, entries.map(e => e.path))) continue;
    if (path === landing + "showcase.css" && isolatedStyles(before, source, false)) apps.add("landing");
    else if (path === landing + "comparison-priorities.json" && validPriorities(source)) apps.add("landing");
    else if (demo.test(path) && isolatedStyles(before, source, true)) apps.add(path.split("/")[1]);
    else return "full";
  }
  const [app] = apps;
  if (app !== "landing" && entries.some(e => editorialDoc.test(e.path) || e.path === fixture)) return "full";
  return apps.size === 1 ? app : "full";
}

const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
export function scope(base, head) {
  try {
    if (![base, head].every(value => /^[a-f0-9]{40}$/.test(value))) return "full";
    git("merge-base", "--is-ancestor", base, head);
    const diff = (...args) => git("diff", "--no-ext-diff", "--no-textconv", "--no-renames", ...args);
    const raw = diff("--raw", "-z", base, head, "--").split("\0");
    if (raw.length > 11 || raw.pop() !== "" || raw.length % 2) return "full";
    const entries = [];
    for (let i = 0; i < raw.length; i += 2) {
      const [oldMode, mode, , , status] = raw[i].slice(1).split(" ");
      const path = raw[i + 1];
      if (!/^[a-zA-Z0-9._/-]+$/.test(path)) return "full";
      if (status !== "M" || mode !== "100644" || oldMode !== mode) return "full";
      entries.push({ oldMode, mode, status, path, before: git("show", base + ":" + path),
        source: git("show", head + ":" + path) });
    }
    return classify(entries);
  } catch { return "full"; }
}

if (process.argv[2] === "--classify") {
  const result = scope(process.argv[3], process.argv[4]);
  console.log("Verifiche richieste:", result);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, "scope=" + result + "\n");
}
