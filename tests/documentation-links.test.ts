// @vitest-environment node
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { posix } from "node:path";
import { expect, it } from "vitest";

// Only inline local links and ATX headings in current documentation.
// Historical documents remain valid targets without becoming scan roots.
function withoutFences(source: string) {
  return source.replace(/^```[^\n]*\n[\s\S]*?^```\s*$/gm, "")
    .replace(/^~~~[^\n]*\n[\s\S]*?^~~~\s*$/gm, "");
}

function linksOutsideCode(source: string) {
  return withoutFences(source).replace(/`[^`\n]*`/g, "");
}

function headings(source: string) {
  const anchors = new Set<string>();
  for (const [, title] of withoutFences(source).matchAll(/^#{1,6}\s+(.+)$/gm)) {
    const base = title.trim().toLowerCase().replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/[^\p{L}\p{M}\p{N} _-]/gu, "").replaceAll(" ", "-");
    let slug = base;
    for (let i = 1; anchors.has(slug); i++) slug = base + "-" + i;
    anchors.add(slug);
  }
  return anchors;
}

function brokenLinks(file: string, files: Set<string>, read: (path: string) => string) {
  const broken: string[] = [];
  for (const [, link] of linksOutsideCode(read(file)).matchAll(/\]\(([^\s)]+)\)/g)) {
    if (/^(?:[a-z]+:|\/\/)/i.test(link)) continue;
    const [path, fragment] = link.split("#");
    const target = path ? posix.normalize(posix.join(path.startsWith("/") ? "." : posix.dirname(file), decodeURIComponent(path))) : file;
    if (!files.has(target) && !files.has(target.replace(/\/$/, "") + "/")) {
      broken.push(file + " -> " + link);
    } else if (fragment && target.endsWith(".md") && !headings(read(target)).has(decodeURIComponent(fragment))) {
      broken.push(file + " -> " + link);
    }
  }
  return broken;
}

it("checks case, relative paths and heading fragments without following examples", () => {
  expect(headings("```md\n## Example\n```")).not.toContain("example");
  const read = (file: string) => file === "README.md" ? "## Qualità\n## Qualità" :
    "[ok](../README.md#qualità-1) [err](../README.md#old) [err](../Readme.md) `[example](x)`";
  expect(brokenLinks("docs/test.md", new Set(["README.md"]), read))
    .toEqual(["docs/test.md -> ../README.md#old", "docs/test.md -> ../Readme.md"]);
});

it("resolves current documentation links against repository paths", () => {
  const files = new Set(execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    { encoding: "utf8" }).split("\0").filter(Boolean));
  for (const file of files) {
    for (let dir = posix.dirname(file); dir !== "."; dir = posix.dirname(dir)) files.add(dir + "/");
  }
  const failures: string[] = [];
  for (const file of files) {
    if (!file.endsWith(".md") || /^\.agents\/(archive|design)\//.test(file)) continue;
    if (/^(\.agents|docs|apps|packages|services)\/|^(README|AGENTS)\.md$/.test(file)) {
      failures.push(...brokenLinks(file, files, path => readFileSync(path, "utf8")));
    }
  }
  expect(failures).toEqual([]);
});
