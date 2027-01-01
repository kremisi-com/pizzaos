import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";

const categories = ["apps", "packages", "services"];

const sourceExtensions = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"]);
const ignoredDirectories = new Set(["node_modules", ".next", "dist", ".turbo", ".vercel", ".nitro", ".output"]);

function collectSourceFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      return ignoredDirectories.has(entry.name) || entry.name.startsWith(".next-") ? [] : collectSourceFiles(entryPath);
    }
    return sourceExtensions.has(extname(entry.name)) ? [entryPath] : [];
  });
}

function getOwner(filePath, workspaceRoot) {
  const parts = relative(workspaceRoot, filePath).split(sep);
  if (!["apps", "packages", "services"].includes(parts[0]) || !parts[1]) {
    return null;
  }
  return { category: parts[0], name: parts[1], parts };
}

function workspaceEntries(root) {
  const entries = new Map();
  for (const category of categories) {
    for (const name of readdirSync(join(root, category))) {
      const directory = join(root, category, name);
      const path = join(directory, "package.json");
      if (!existsSync(path)) continue;
      const manifest = JSON.parse(readFileSync(path, "utf8"));
      if (!manifest.name) continue;
      if (entries.has(manifest.name)) throw new Error(`Duplicate workspace: ${manifest.name}`);
      entries.set(manifest.name, { directory, manifest });
    }
  }
  return entries;
}

function imports(filePath, source) {
  const specifiers = new Set();
  function visit(node) {
    let literal;
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) literal = node.moduleSpecifier;
    if (ts.isExternalModuleReference(node)) literal = node.expression;
    if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) literal = node.argument.literal;
    if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(node.expression) && node.expression.text === "require"))) literal = node.arguments[0];
    if (literal && ts.isStringLiteralLike(literal)) specifiers.add(literal.text);
    ts.forEachChild(node, visit);
  }
  visit(ts.createSourceFile(filePath, source, ts.ScriptTarget.Latest));
  return specifiers;
}

function resolveTarget(specifier, filePath, owner, root, entries, violations) {
  if (isAbsolute(specifier)) return resolve(specifier);
  if (specifier.startsWith("src/") && owner.category === "apps") return join(root, "apps", owner.name, specifier);
  if (specifier.startsWith(".")) return resolve(dirname(filePath), specifier);
  if (specifier.startsWith("@/") && owner.category === "apps") {
    return join(root, owner.category, owner.name, "src", specifier.slice(2));
  }
  const parts = specifier.split("/");
  if (categories.includes(parts[0])) return join(root, specifier);
  const name = parts.slice(0, specifier.startsWith("@") ? 2 : 1).join("/");
  const entry = entries.get(name);
  if (!entry) {
    if (specifier.startsWith("@pizzaos/")) violations.push(`${specifier}: unknown workspace`);
    return;
  }
  const { directory, manifest } = entry;
  const key = "." + specifier.slice(name.length);
  const exported = typeof manifest.exports === "string"
    ? (key === "." ? manifest.exports : undefined)
    : manifest.exports?.[key];
  if (key === "." && manifest.exports && !exported) violations.push(specifier + ": package root is not exported");
  if (key !== "." && !exported) violations.push(`${specifier}: deep package import`);
  return join(directory, exported ?? (key === "." ? manifest.main ?? "src/index" : key));
}

function inspect(filePath, source, root, entries, onDependency, onFeatureImport) {
  const owner = getOwner(filePath, root);
  if (!owner) return [];

  const violations = [];
  for (const specifier of imports(filePath, source)) {
    const path = resolveTarget(specifier, filePath, owner, root, entries, violations);
    if (!path) continue;
    const target = getOwner(path, root);
    if (!target) continue;
    onDependency?.(path);
    const sameWorkspace = owner.category === target.category && owner.name === target.name;
    if (!sameWorkspace && target.category === "packages" && (isAbsolute(specifier) || specifier.startsWith("src/") || specifier.startsWith(".") || specifier.startsWith("@/") || categories.includes(specifier.split("/")[0]))) {
      violations.push(`${specifier}: use a public package entry point`);
    }
    if (owner.category === "packages" && target.category !== "packages") {
      violations.push(`${specifier}: shared package imports application or service code`);
    }
    if (owner.category === "services" && target.category === "services" && !sameWorkspace) {
      violations.push(`${specifier}: service imports another service implementation`);
    }
    if (owner.category === "services" && target.category === "apps") {
      violations.push(`${specifier}: service imports app`);
    }
    if (owner.category === "apps" && target.category === "apps" && !sameWorkspace) {
      violations.push(`${specifier}: app imports another app`);
    }
    if (owner.category === "apps" && target.category === "services") {
      violations.push(`${specifier}: app imports service implementation`);
    }
    if (owner.category === "apps" && owner.parts[2] === "src" && owner.parts[3] === "features") {
      if (owner.name === "admin" && target.parts.includes("composition")) {
        violations.push(`${specifier}: admin feature imports app composition`);
      }
      if (sameWorkspace && target.parts[2] === "src" && target.parts[3] === "features" &&
          owner.parts[4] !== target.parts[4] && target.parts.length > 5 && !/^index(\.\w+)?$/.test(target.parts.slice(5).join("/"))) {
        onFeatureImport?.(`${relative(root, filePath)} -> ${relative(root, path)}`);
      }
    }
  }
  return violations;
}

export function findBoundaryViolations(filePath, source, workspaceRoot) {
  return inspect(filePath, source, workspaceRoot, workspaceEntries(workspaceRoot));
}

function resolveSource(base, knownFiles) {
  const stem = base.replace(/\.(jsx?|mjs|cjs)$/, "");
  const candidates = [base];
  for (const extension of sourceExtensions) candidates.push(stem + extension);
  for (const extension of sourceExtensions) candidates.push(join(base, "index" + extension));
  return candidates.find(path => knownFiles.has(path));
}

export function checkArchitecture(workspaceRoot, onFeatureImport) {
  const violations = [];
  const entries = workspaceEntries(workspaceRoot);
  const graph = new Map();
  const knownFiles = new Set(categories.flatMap(category => collectSourceFiles(join(workspaceRoot, category))));
  for (const filePath of knownFiles) {
    const dependencies = new Set();
    function addDependency(path) {
      const dependency = resolveSource(path, knownFiles);
      if (dependency) dependencies.add(dependency);
    }
    const source = readFileSync(filePath, "utf8");
    for (const violation of inspect(filePath, source, workspaceRoot, entries, addDependency, onFeatureImport)) {
      violations.push(`${relative(workspaceRoot, filePath)}: ${violation}`);
    }
    graph.set(filePath, dependencies);
  }
  violations.push(...findCircularDependencies(graph, workspaceRoot));
  return violations;
}

function findCircularDependencies(graph, workspaceRoot) {
  const visited = new Set();
  const active = new Set();
  const stack = [];
  const cycles = new Set();
  function visit(filePath) {
    if (active.has(filePath)) {
      const cycle = [...stack.slice(stack.indexOf(filePath)), filePath];
      cycles.add(cycle.map((path) => relative(workspaceRoot, path)).join(" -> "));
      return;
    }
    if (visited.has(filePath)) return;
    visited.add(filePath);
    active.add(filePath);
    stack.push(filePath);
    for (const dependency of graph.get(filePath) ?? []) visit(dependency);
    stack.pop();
    active.delete(filePath);
  }
  for (const filePath of graph.keys()) visit(filePath);
  return [...cycles].map((cycle) => `circular dependency: ${cycle}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const workspaceRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const review = process.argv.includes("--review-features") ? (edge) => console.log(edge) : undefined;
  const violations = checkArchitecture(workspaceRoot, review);
  if (violations.length > 0) {
    process.stderr.write(`${violations.join("\n")}\n`);
    process.exitCode = 1;
  } else {
    process.stdout.write("Architecture boundaries pass.\n");
  }
}
