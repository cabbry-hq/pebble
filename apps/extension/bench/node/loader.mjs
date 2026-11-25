// Lets Node run Pebble's TypeScript the way the extension's bundler does: "@/…" is packages/app/src/,
// "#imports" (WXT's virtual module) is bench/node/shim.ts, and relative imports may leave
// out ".ts" or "/index.ts". Registered by register.mjs; Node strips the types itself.
import { existsSync, statSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const APP = fileURLToPath(new URL("../../../../packages/app/", import.meta.url));
const SHIM = pathToFileURL(`${ROOT}bench/node/shim.ts`).href;

export async function resolve(specifier, context, next) {
  if (specifier === "#imports") return { url: SHIM, shortCircuit: true, format: "module-typescript" };
  let spec = specifier;
  if (spec.startsWith("@/")) spec = pathToFileURL(`${APP}src/${spec.slice(2)}`).href;
  if ((spec.startsWith(".") || spec.startsWith("file:")) && context.parentURL?.endsWith(".ts")) {
    const path = fileURLToPath(new URL(spec, context.parentURL));
    for (const candidate of [path, `${path}.ts`, `${path}/index.ts`]) {
      if (existsSync(candidate) && statSync(candidate).isFile()) return next(pathToFileURL(candidate).href, context);
    }
  }
  return next(spec, context);
}
