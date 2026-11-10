// node --experimental-transform-types --import ./bench/spell/register.mjs bench/spell/score.ts
// Lets relative imports in Pebble's TypeScript leave out ".ts", as the extension's bundler does.
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith(".") && context.parentURL?.endsWith(".ts")) {
      const path = fileURLToPath(new URL(specifier, context.parentURL));
      if (!existsSync(path) && existsSync(`${path}.ts`)) return next(pathToFileURL(`${path}.ts`).href, context);
    }
    return next(specifier, context);
  },
});
