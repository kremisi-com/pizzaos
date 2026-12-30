import { createHash } from "node:crypto";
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

// Compare the entire source after reversing only established presentation
// transformations. This file runs directly from the base without npm packages.
function motionTemplate(source) {
  const declaration = /^    const Content = id === "(ai|hero)" \? MotionReveal : "div";\n/m;
  const start = '        <Content className="limit">\n          <div className="intro">';
  const end = "        </Content>\n      </section>";
  if (declaration.test(source)) {
    if (!source.includes(start) || !source.includes(end) ||
        source.match(/\bContent\b/g)?.length !== 3 ||
        !source.includes('import { MotionReveal } from "../home/components/motion-reveal";')) return null;
    source = source.replace(declaration, "").replace(start, start.replace("Content", "div"))
      .replace(end, end.replace("Content", "div"));
  }
  return source.replace(/^([ ]+)<MotionReveal(?: delay=\{(?:0|[1-9]\d{0,2})\})?(?: stagger)?(?: variant="(?:fade-up|fade-down|fade-scale)")?>$/gm,
    "$1<MotionReveal>");
}

function isolatedMotion(before, source) {
  const template = motionTemplate(before);
  return before !== source && template !== null && template === motionTemplate(source);
}

const coverage = /^\.agents\/product-definition\/mcp-coverage\/[a-z0-9-]+\.json$/;
function presentationRecord(entry, entries) {
  if (entry.status !== "A" || entry.oldMode !== "000000" || !coverage.test(entry.path)) return false;
  try {
    const record = JSON.parse(entry.source);
    const decision = record.decisions[0];
    const change = decision.changes[0];
    const component = entries.find(e => e.path === landing + "showcase.tsx");
    return record.schemaVersion === 1 && Array.isArray(record.decisions) && record.decisions.length === 1 &&
      decision.coverage === "panel" && Array.isArray(decision.tools) && !decision.tools.length &&
      [decision.feature, decision.reason].every(value => typeof value === "string" && value.trim()) &&
      Array.isArray(decision.changes) && decision.changes.length === 1 && component && change.path === component.path &&
      change.digest === createHash("sha256").update(component.source.replaceAll("\r\n", "\n")).digest("hex");
  } catch { return false; }
}

export function classify(entries) {
  const apps = new Set();
  for (const entry of entries) {
    const { path, oldMode, mode, status, before, source } = entry;
    if (mode === "100644" && presentationRecord(entry, entries)) continue;
    if (mode !== "100644" || oldMode !== mode || status !== "M") return "full";
    if (editorialDoc.test(path)) continue;
    if (path === fixture && expectedValues(before, source, entries.map(e => e.path))) continue;
    if (path === landing + "showcase.tsx" && isolatedMotion(before, source)) apps.add("landing");
    else if (path === landing + "showcase.css" && isolatedStyles(before, source, false)) apps.add("landing");
    else if (path === landing + "comparison-priorities.json" && validPriorities(source)) apps.add("landing");
    else if (demo.test(path) && isolatedStyles(before, source, true)) apps.add(path.split("/")[1]);
    else return "full";
  }
  if (entries.some(e => e.path === landing + "showcase.tsx") &&
      entries.filter(e => coverage.test(e.path)).length !== 1) return "full";
  const [app] = apps;
  if (app !== "landing" && entries.some(e => editorialDoc.test(e.path) || e.path === fixture)) return "full";
  return apps.size === 1 ? app : "full";
}

const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
// A release-only decision. Never narrows the verification of a PR or merge group.
const documentation = /^(?:(?:docs|\.agents\/(?:product-definition|design))\/[a-zA-Z0-9._/-]+\.md|(?:(?:apps|services|packages)\/[a-zA-Z0-9._/-]+\/)?(?:AGENTS|README)\.md)$/;
export function documentationOnly(base, head, read = git) {
  try {
    if (![base, head].every(value => /^[a-f0-9]{40}$/.test(value)) || base === head) return false;
    read("merge-base", "--is-ancestor", base, head);
    const raw = read("diff", "--no-ext-diff", "--no-textconv", "--no-renames", "--raw", "-z", base, head, "--").split("\0");
    if (raw.pop() !== "" || raw.length % 2 || !raw.length) return false;
    for (let i = 0; i < raw.length; i += 2) {
      const [oldMode, mode, , , status] = raw[i].slice(1).split(" ");
      const allowed = (status === "M" && oldMode === "100644" && mode === "100644") ||
        (status === "A" && oldMode === "000000" && mode === "100644") ||
        (status === "D" && oldMode === "100644" && mode === "000000");
      if (!allowed || !documentation.test(raw[i + 1])) return false;
    }
    return true;
  } catch { return false; }
}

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
      if (status !== "M" && !(status === "A" && coverage.test(path))) return "full";
      entries.push({ oldMode, mode, status, path, before: status === "A" ? "" : git("show", base + ":" + path),
        source: git("show", head + ":" + path) });
    }
    return classify(entries);
  } catch { return "full"; }
}

if (process.argv[2] === "--classify") {
  const result = scope(process.argv[3], process.argv[4]);
  console.log("Verifiche richieste:", result);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, "scope=" + result + "\n");
  if (process.env.GITHUB_OUTPUT && process.env.GITHUB_EVENT_NAME === "push" &&
      documentationOnly(process.argv[3], process.argv[4])) appendFileSync(process.env.GITHUB_OUTPUT, "documentation=true\n");
}
