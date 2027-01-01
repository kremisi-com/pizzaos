import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { posix } from "node:path";
import ts from "typescript";

const git = (...args) => execFileSync("git", ["-c", "core.quotePath=false", ...args], { encoding: "utf8", maxBuffer: 8 * 1024 ** 2 }).trimEnd();
const revision = git("rev-parse", "--verify", "--end-of-options", (process.argv[2] ?? "HEAD") + "^{commit}");
const files = git("ls-tree", "-r", "--name-only", revision, "--", "apps", "packages", "services")
  .split("\n").filter(path => /\.(ts|tsx)$/.test(path) && !/(\.(d|spec|test)\.tsx?$|\/(tests?|__tests__|benchmarks)\/|\.config\.ts$)/.test(path));
const history = git("log", "-80", "--format=%H", "--name-only", revision).split("\n");
const churn = new Map();
for (const path of history) churn.set(path, (churn.get(path) ?? 0) + 1);

// Inspect committed blobs in one batch, independent of worktree edits or line endings.
const blobs = execFileSync("git", ["cat-file", "--batch"], {
  input: files.map(path => revision + ":" + path + "\n").join(""),
  maxBuffer: 64 * 1024 ** 2,
});
let offset = 0;
const functions = [], doubleCasts = [], emptyCatches = [], featureImports = [];
const bodies = new Map(), shapes = new Map();
const fingerprint = text => createHash("sha256").update(text).digest("hex");
const printer = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed });
const branches = new Set([
  ts.SyntaxKind.IfStatement, ts.SyntaxKind.CaseClause, ts.SyntaxKind.ConditionalExpression,
  ts.SyntaxKind.CatchClause, ts.SyntaxKind.ForStatement, ts.SyntaxKind.ForOfStatement,
  ts.SyntaxKind.ForInStatement, ts.SyntaxKind.WhileStatement, ts.SyntaxKind.DoStatement,
]);
const logical = new Set([ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken]);

for (const path of files) {
  const end = blobs.indexOf(10, offset);
  const size = Number(blobs.toString("utf8", offset, end).split(" ")[2]);
  if (!Number.isInteger(size)) throw new Error("Blob Git mancante per " + path);
  offset = end + 1;
  const source = ts.createSourceFile(path, blobs.toString("utf8", offset, offset + size), ts.ScriptTarget.Latest);
  offset += size + 1;
  if (source.parseDiagnostics.length) throw new Error("Sorgente non analizzabile " + path);
  const location = node => ({ path, line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, commits: churn.get(path) ?? 0 });
  const feature = path.match(/^(apps\/[^/]+\/src\/features\/[^/]+)\//)?.[1];
  function group(map, node, origin = node) {
    const key = printer.printNode(ts.EmitHint.Unspecified, node, source);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push({ ...location(origin), fingerprint: fingerprint(key) });
  }
  function visit(node, active) {
    if (ts.isFunctionLike(node) && node.body) {
      active = { ...location(node), complexity: 1 };
      functions.push(active);
      if (ts.isBlock(node.body) && node.body.statements.length >= 4) group(bodies, node.body);
    }
    if (active && (branches.has(node.kind) || (ts.isBinaryExpression(node) && logical.has(node.operatorToken.kind)))) {
      active.complexity++;
    }
    if ((ts.isInterfaceDeclaration(node) || ts.isTypeLiteralNode(node)) && node.members.length >= 4) {
      group(shapes, ts.factory.createTypeLiteralNode(node.members), node);
    }
    if (ts.isAsExpression(node) && ts.isAsExpression(node.expression)) {
      doubleCasts.push({ ...location(node), fingerprint: fingerprint(printer.printNode(ts.EmitHint.Unspecified, node, source)) });
    }
    if (ts.isCatchClause(node) && !node.block.statements.length) emptyCatches.push(location(node));
    if (feature && (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
      const spec = node.moduleSpecifier.text;
      const target = spec.startsWith("@/") ? posix.join(path.split("/").slice(0, 2).join("/"), "src", spec.slice(2))
        : posix.join(posix.dirname(path), spec);
      const other = target.match(/^(apps\/[^/]+\/src\/features\/[^/]+)/)?.[1];
      if (other && other !== feature) featureImports.push({ ...location(node), target });
    }
    ts.forEachChild(node, child => visit(child, active));
  }
  visit(source);
}

const repeated = map => [...map.values()].filter(items => items.length > 1);
const result = {
  revision, typescript: ts.version, files: files.length, historyDepth: history.filter(line => /^[a-f0-9]{40}$/.test(line)).length,
  functions: functions.length,
  complex: functions.filter(fn => fn.complexity >= 20).sort((a, b) => b.complexity - a.complexity),
  duplicateBodies: repeated(bodies), duplicateShapes: repeated(shapes), doubleCasts, emptyCatches, featureImports,
};
console.log(JSON.stringify(result, null, 2));
