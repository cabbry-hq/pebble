import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { moduleChecksum } from "./systems";

const dirs: string[] = [];
const temp = () => {
  const dir = mkdtempSync(join(tmpdir(), "pebble-module-"));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("moduleChecksum", () => {
  it("checks a module the same wherever it is kept, and tells its code apart", () => {
    const here = join(temp(), "gec");
    mkdirSync(here);
    writeFileSync(join(here, "module.ts"), 'import { x } from "./helper";\nexport const check = x;\n');
    writeFileSync(join(here, "helper.ts"), "export const x = 1;\n");
    const there = join(temp(), "elsewhere", "gec");
    cpSync(here, there, { recursive: true });
    expect(moduleChecksum(join(there, "module.ts"))).toBe(moduleChecksum(join(here, "module.ts")));
    writeFileSync(join(there, "helper.ts"), "export const x = 2;\n");
    expect(moduleChecksum(join(there, "module.ts"))).not.toBe(moduleChecksum(join(here, "module.ts")));
  });
});
