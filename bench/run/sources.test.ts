import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { closure, packageVersions } from "./sources";

let dir = "";
const project = (files: Record<string, string>) => {
  dir = mkdtempSync(join(tmpdir(), "pebble-closure-"));
  for (const [name, code] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), code);
  }
  return (name: string) => join(dir, name);
};
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("closure", () => {
  it("follows every import that runs and skips type-only ones", () => {
    const at = project({
      "main.ts": [
        'import { a } from "./a";',
        'import type { T } from "./types";',
        'import { type U, b } from "./b";',
        'export * from "./c";',
        'import "./side";',
        'const d = await import("./d");',
        'import { readFileSync } from "node:fs";',
        'import { x } from "@scope/pkg/deep";',
        'import y from "plain/sub";',
      ].join("\n"),
      "a.ts": "export const a = 1;",
      "types.ts": "export type T = number;",
      "b/index.ts": "export const b = 2;\nexport type U = string;",
      "c.ts": "export const c = 3;",
      "side.ts": "export {};",
      "d.ts": "export default 4;",
    });
    expect(closure([at("main.ts")])).toEqual({
      files: ["a.ts", "b/index.ts", "c.ts", "d.ts", "main.ts", "side.ts"].map(at).sort(),
      packages: { "@scope/pkg": [dir], plain: [dir] },
    });
  });

  it("refuses a local import it can't find, so no checksum misses it", () => {
    const at = project({ "main.ts": 'import { a } from "./missing";' });
    expect(() => closure([at("main.ts")])).toThrow(/can't resolve "\.\/missing"/);
  });
});

describe("packageVersions", () => {
  const manifest = (name: string, version: string, dependencies = {}) =>
    JSON.stringify({ name, version, dependencies });

  it("finds each package from the folder that imports it, with its dependencies", () => {
    const at = project({
      "node_modules/a/package.json": manifest("a", "1.0.0", { b: "^2" }),
      "node_modules/b/package.json": manifest("b", "2.0.0"),
      "elsewhere/node_modules/a/package.json": manifest("a", "1.5.0"),
    });
    expect(packageVersions({ a: [at("src"), at("elsewhere/src")] })).toEqual(["a@1.0.0", "a@1.5.0", "b@2.0.0"]);
  });

  it("refuses a package Node wouldn't find", () => {
    const at = project({ "main.ts": "" });
    expect(() => packageVersions({ "pebble-no-such-package": [at("src")] })).toThrow(/isn't installed/);
  });
});
