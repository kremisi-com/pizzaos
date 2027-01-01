import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

function audit(ref) {
  const script = fileURLToPath(new URL("./quality-audit.mjs", import.meta.url));
  return JSON.parse(execFileSync(process.execPath, [script, ref], {
    encoding: "utf8", maxBuffer: 16 * 1024 ** 2,
  }));
}

// Count copies beyond the first. Adding a third copy to a pair is still a regression.
function copies(groups) {
  return groups.reduce((total, items) => total + items.length - 1, 0);
}

function additions(before, after) {
  const available = new Map();
  for (const { fingerprint } of before) available.set(fingerprint, (available.get(fingerprint) ?? 0) + 1);
  return after.filter(({ fingerprint }) => {
    const remaining = available.get(fingerprint);
    if (!remaining) return true;
    available.set(fingerprint, remaining - 1);
    return false;
  }).map(item => item.path + "#" + item.line);
}

const measures = [
  ["Doppi cast", report => report.doubleCasts.length, report => report.doubleCasts],
  ["Copie di corpi di funzione", report => copies(report.duplicateBodies), report => report.duplicateBodies.flatMap(group => group.slice(1))],
  ["Catch senza istruzioni", report => report.emptyCatches.length, false],
  ["Copie di strutture di tipi", report => copies(report.duplicateShapes), false],
  ["Funzioni con indice ≥ 20", report => report.complex.length, false],
];

export function compareQuality(base, candidate) {
  return measures.map(([name, count, blocking]) => {
    const before = count(base);
    const after = count(candidate);
    const added = blocking ? additions(blocking(base), blocking(candidate)) : [];
    return { name, before, after, regression: added.length > 0, added: added.join(", ") };
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , from, to = "HEAD"] = process.argv;
  if (!from) throw new Error("Indicare la revisione di base.");
  const base = audit(from);
  const candidate = audit(to);
  console.log(base.revision, "→", candidate.revision);
  const rows = compareQuality(base, candidate);
  console.table(rows);
  for (const row of rows.filter(item => item.regression)) {
    console.error(row.name, row.before, "→", row.after, row.added);
    process.exitCode = 1;
  }
}
