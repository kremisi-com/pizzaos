import { scope } from "./change-scope.mjs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { AGENT_TOOLS } from "../services/checkout-api/src/mcp/agents-registry.ts";
import { MCP_TOOL_NAMES } from "../services/checkout-api/src/mcp/registry.ts";
import { CUSTOMER_MCP_TOOL_NAMES } from "../services/checkout-api/src/mcp/customer/registry.ts";

const directory = ".agents/product-definition/mcp-coverage";
const root = fileURLToPath(new URL("../", import.meta.url));
const statuses = new Set(["exposed", "panel", "deferred"]);
const knownTools = new Set([...AGENT_TOOLS, ...MCP_TOOL_NAMES, ...CUSTOMER_MCP_TOOL_NAMES]);
const productRoots = /^(apps\/[^/]+\/(?:app|src)\/|services\/[^/]+\/src\/|packages\/[^/]+\/src\/)/;
const workspaceManifest = /^(apps|services|packages)\/[^/]+\/package\.json$/;

export function isProductChange(path) {
  return (productRoots.test(path) && /\.(?:[cm]?[jt]sx?|sql|css|scss|json)$/.test(path)
    && !/(?:^|\/)(?:test|tests|fixtures|__tests__|__fixtures__)(?:\/|\.)|\.(?:test|spec|fixture)\./.test(path))
    || workspaceManifest.test(path);
}

export function changeDigest(content) {
  return content === null ? "deleted"
    : createHash("sha256").update(content.toString("utf8").replace(/\r\n/g, "\n")).digest("hex");
}

export function validateDecisions(manifest, document) {
  if (document?.schemaVersion !== 1 || !Array.isArray(document.decisions) || document.decisions.length === 0) {
    throw new Error(`${manifest}: registro delle decisioni non valido.`);
  }
  for (const decision of document.decisions) {
    if (!decision || typeof decision.feature !== "string" || !decision.feature.trim()
      || typeof decision.reason !== "string" || !decision.reason.trim()
      || !statuses.has(decision.coverage) || !Array.isArray(decision.tools)
      || (decision.coverage === "exposed" ? decision.tools.length === 0 : decision.tools.length !== 0)
      || decision.tools.some(tool => !knownTools.has(tool))
      || new Set(decision.tools).size !== decision.tools.length
      || !Array.isArray(decision.changes) || decision.changes.length === 0
      || decision.changes.some(change => !change || typeof change.path !== "string" || !isProductChange(change.path)
        || change.path.split("/").includes("..") || !/^(?:[a-f0-9]{64}|deleted)$/.test(change.digest))
      || new Set(decision.changes.map(change => change.path)).size !== decision.changes.length) {
      throw new Error(`${manifest}: dichiarare funzionalità, motivazione, copertura, tool esposti e variazioni di prodotto.`);
    }
  }
  return document.decisions;
}

export function uncoveredChanges(changes, decisions) {
  const covered = new Set(decisions.flatMap(decision => decision.changes.map(change => JSON.stringify([change.path, change.digest]))));
  return changes.filter(change => !covered.has(JSON.stringify([change.path, change.digest])));
}

function git(args) {
  return execFileSync("git", ["-c", "core.safecrlf=false", ...args], { cwd: root, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
}

function productChanges(base) {
  if (!base || base.startsWith("-")) throw new Error("Indicare una revisione Git di base.");
  git(["rev-parse", "--verify", `${base}^{commit}`]);
  const changedPaths = new Set([
    ...git(["diff", "--name-only", "--no-renames", "-z", base, "--"]).split("\0"),
    ...git(["ls-files", "--others", "--exclude-standard", "-z"]).split("\0"),
  ]);
  const changes = [...changedPaths].filter(isProductChange).sort().map(path => {
    const target = resolve(root, path);
    return { path, digest: changeDigest(existsSync(target) ? readFileSync(target) : null) };
  });
  const manifests = readdirSync(new URL(`../${directory}/`, import.meta.url))
    .filter(name => name.endsWith(".json")).map(name => `${directory}/${name}`);
  const decisions = manifests.flatMap(path => {
    const document = JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
    const valid = validateDecisions(path, document);
    return changedPaths.has(path) ? valid : [];
  });
  // Exemption applies only to a clean, committed, classified diff.
  const isolated = !git(["status", "--porcelain", "--untracked-files=normal"]).trim() &&
    scope(git(["rev-parse", base]).trim(), git(["rev-parse", "HEAD"]).trim()) !== "full";
  return { changes: isolated ? [] : changes, decisions };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    const [base, option, ...extra] = process.argv.slice(2);
    if (extra.length || option && option !== "--pending") throw new Error("Uso: node scripts/check-mcp-coverage.mjs <base> [--pending]");
    const { changes, decisions } = productChanges(base);
    const missing = uncoveredChanges(changes, decisions);
    if (option === "--pending") {
      process.stdout.write(`${JSON.stringify(missing, null, 2)}\n`);
    } else if (missing.length) {
      throw new Error(`Serve una decisione sulla copertura MCP per:\n${missing.map(change => `- ${change.path}`).join("\n")}\nDettagli in .agents/product-definition/mcp-coverage/README.md.`);
    } else {
      process.stdout.write(`Copertura MCP dichiarata per ${changes.length} variazioni di prodotto.\n`);
    }
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
