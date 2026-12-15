import { spawn } from "node:child_process";
import { fileURLToPath, URL } from "node:url";
import process from "node:process";
import { mkdir, readFile } from "node:fs/promises";
import { withPreservedNextConfiguration } from "./next-type-state.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));

/** Use pnpm's Node entrypoint so Windows never needs a command shell. */
export async function runPnpm(args, environment = {}) {
  const entrypoint = process.env.npm_execpath;
  if (!entrypoint || !/\.(?:c?js|mjs)$/i.test(entrypoint)) {
    throw new Error("Avvia questo controllo tramite il comando pnpm documentato.");
  }
  const name = `pnpm ${args.join(" ")}`;
  process.stdout.write(`\n${name}\n`);
  const code = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [entrypoint, ...args], {
      cwd: root, stdio: "inherit", shell: false, env: { ...process.env, ...environment }, windowsHide: true,
    });
    child.once("error", reject);
    child.once("exit", code => resolve(code ?? 1));
  });
  if (code !== 0) throw new Error(`Controllo fallito (${code}): ${name}`);
}

export async function runBrowserSuite(configuration) {
  const directory = new URL("../.codex/evidence/", import.meta.url);
  await mkdir(directory, { recursive: true });
  const name = configuration ?? "poc";
  const run = Date.now();
  const report = new URL(`browser-${name}-${run}.json`, directory);
  const artifacts = new URL(`../.codex/test-results/${name}-${run}/`, import.meta.url);
  const args = configuration ? ["exec", "playwright", "test", "--config", `playwright.${configuration}.config.ts`]
    : ["e2e"];
  await withPreservedNextConfiguration(() => runPnpm([...args, "--reporter=line,json", "--output", fileURLToPath(artifacts)], { PLAYWRIGHT_JSON_OUTPUT_FILE: fileURLToPath(report) }));
  const results = JSON.parse(await readFile(report, "utf8"));
  if (!results.stats?.expected || results.stats.skipped || results.stats.unexpected || results.stats.flaky) {
    throw new Error(`Suite browser ${name} incompleta: richiede scenari eseguiti, zero skip e zero retry instabili.`);
  }
  return results;
}

function collectSpecs(suite) {
  return [...(suite.specs ?? []), ...(suite.suites ?? []).flatMap(collectSpecs)];
}

export function verifyPilotReport(report, tag) {
  const specs = collectSpecs(report);
  const tests = specs.flatMap(spec => spec.tests);
  if (!specs.some(spec => spec.tags?.includes(tag) && spec.tests.length > 0)) {
    throw new Error(`Scenario obbligatorio assente: @${tag}`);
  }
  if (tests.length !== report.stats?.expected || tests.some(test =>
    test.expectedStatus !== "passed" || test.results.length !== 1 || test.results[0].status !== "passed"
  )) {
    throw new Error(`Il pilota richiede il successo effettivo al primo tentativo: @${tag}`);
  }
}

export function reportFailure(error) {
  process.stderr.write(`${error instanceof Error ? error.message : "Verifica non riuscita."}\n`);
  process.exitCode = 1;
}
