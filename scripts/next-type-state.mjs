import { readFile, writeFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);

/** Isolated Next builds must not leave their temporary type paths in the checkout. */
export async function withPreservedNextConfiguration(action, repository = root) {
  const files = ["landing", "client", "admin"].flatMap(app =>
    ["tsconfig.json", "next-env.d.ts"].map(name => new URL(`apps/${app}/${name}`, repository)));
  const originals = await Promise.all(files.map(async file => ({ file, bytes: await readFile(file) })));
  try {
    return await action();
  } finally {
    await Promise.all(originals.map(async ({ file, bytes }) => {
      if (!(await readFile(file)).equals(bytes)) await writeFile(file, bytes);
    }));
  }
}
