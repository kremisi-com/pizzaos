import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { databaseConnection } from "./commercial-schema.mjs";
import { activate, prepare, releaseRequest, repository, requireValid, selectSource, snapshot, verifyBinding } from "./release-control.mjs";
import { pilotCallback, provider } from "./release-provider.mjs";

const env = process.env;
const minimal = { PATH: env.PATH, HOME: env.HOME, CI: "true" };
const phase = process.argv[2];
const file = key => join(env.RUNNER_TEMP, "control-" + key + ".json");
const readState = key => JSON.parse(readFileSync(file(key), "utf8"));
const save = (key, value) => writeFileSync(file(key), JSON.stringify(value), { flag: "wx", mode: 0o600 });

function run(cmd, args, extra = {}) {
  return execFileSync(cmd, args, {
    env: { ...minimal, ...extra }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 90000
  }).trim();
}

function source(command) {
  requireValid(env.GH_TOKEN && run("git", ["rev-parse", "HEAD"]) === env.GITHUB_SHA);
  return selectSource(command, env.GITHUB_SHA, {
    read: path => JSON.parse(run("gh", ["api", "repos/" + repository + "/" + path], { GH_TOKEN: env.GH_TOKEN })),
    ancestor: (sha, head) => run("git", ["merge-base", "--is-ancestor", sha, head]) === "",
    blob: (sha, path) => run("git", ["rev-parse", "--verify", sha + ":" + path])
  });
}

function schema(command) {
  const role = env.PIZZAOS_DATABASE_APPLICATION_ROLE;
  const profile = verifyBinding(command, JSON.parse(env.PIZZAOS_RELEASE_BINDING), role);
  databaseConnection(env.DATABASE_URL, profile, false);
  run("pnpm", ["--filter", "@pizzaos/checkout-api", "schema:verify"], {
    PIZZAOS_EXPECTED_DATABASE_HOST: profile.databaseHost, PIZZAOS_EXPECTED_DATABASE_NAME: profile.database,
    PIZZAOS_EXPECTED_ENVIRONMENT: profile.environment, PIZZAOS_ENVIRONMENT: profile.environment,
    PIZZAOS_RELEASE_TARGET: command.target, PIZZAOS_DATABASE_APPLICATION_ROLE: role, DATABASE_URL: env.DATABASE_URL
  });
}

async function finish(command, ports) {
  const mutating = command.operation !== "verify";
  let outcome = mutating && existsSync(file("activation")) ? "uncertain" : "failed";
  let expected;
  if (existsSync(file("outcome"))) {
    const current = readState("outcome");
    requireValid(["failed", "success", "recovered", "uncertain"].includes(current));
    if (current !== "success" || env.PUBLICATION === "success") outcome = current;
    if (outcome === "success" || outcome === "recovered") expected = readState("prepared")[outcome === "success" ? "after" : "before"];
  }
  const deployments = await snapshot(command, ports);
  if (expected && !isDeepStrictEqual(expected, deployments)) outcome = mutating ? "uncertain" : "failed";
  const result = { outcome, deployments };
  ports.record("esito", result);
  try { await pilotCallback(command, env.PIZZAOS_RELEASE_AUTH, "result", result); }
  catch {
    // The receipt is idempotent and contains the same complete observation.
    await pilotCallback(command, env.PIZZAOS_RELEASE_AUTH, "result", result);
  }
  if (env.PUBLICATION === "success") requireValid(outcome === "success");
}

async function main() {
  const command = releaseRequest(env);
  if (phase === "preflight") {
    const selected = source(command);
    schema(command);
    console.log("Verificati revisione, provenienza, inventario e schema applicativo.");
    writeFileSync(env.GITHUB_OUTPUT, "sha=" + selected.sha + "\nattempt=" + selected.attempt + "\n", { flag: "a" });
    return;
  }
  const selected = { sha: env.SELECTED_SHA, attempt: Number(env.SOURCE_ATTEMPT) };
  command.sourceAttempt = String(selected.attempt);
  function authorized() {
    requireValid(isDeepStrictEqual(source(command), selected));
  }
  if (phase === "claim") {
    authorized();
    await pilotCallback(command, env.PIZZAOS_RELEASE_AUTH, "claim");
    save("claimed", { command, selected });
    return;
  }
  requireValid(isDeepStrictEqual(readState("claimed"), { command, selected }));
  const ports = provider(env, command, authorized);
  if (phase === "stage") {
    authorized();
    save("prepared", await prepare(command, selected, ports));
  } else if (phase === "publish") {
    authorized();
    save("activation", true);
    const outcome = await activate(command, selected, readState("prepared"), ports);
    save("outcome", outcome);
    requireValid(outcome === "success");
  } else if (phase === "result") {
    await finish(command, ports);
  } else requireValid(false);
}

try { await main(); }
catch {
  // Child processes and provider exceptions can carry secrets. Only the
  // validated phase and the deployment snapshots are suitable for Actions.
  console.error("Rilascio non confermato. Controllare il registro e i domini prima di riprovare.");
  process.exitCode = 1;
}
