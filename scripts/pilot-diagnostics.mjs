import { readFileSync, readdirSync } from "node:fs";

export function summary(file) {
  try {
    const { stats } = JSON.parse(readFileSync(file, "utf8"));
    return Object.fromEntries(["expected", "unexpected", "skipped", "flaky", "duration"]
      .filter(key => Number.isFinite(stats?.[key])).map(key => [key, stats[key]]));
  } catch {
    return {};
  }
}

if (import.meta.main) {
  console.log(process.env.GITHUB_SHA);
  const dir = ".codex/evidence";
  let files = [];
  try { files = readdirSync(dir); } catch { /* No report before Playwright starts. */ }
  for (const suite of ["individual", "pilot-extensions"]) {
    const file = files.filter(f => f.startsWith("browser-" + suite + "-") && f.endsWith(".json")).sort().at(-1);
    if (file) console.log(suite, summary(dir + "/" + file));
  }
}
