import path from "node:path";

// Bundles one fixture (FIXTURE, a .jsx file here; base-ui-dialog by default) for
// the e2e steps; see bundleFixture in e2e/harness.mjs.
const root = path.resolve(import.meta.dirname, "../..");
const name = process.env.FIXTURE ?? "base-ui-dialog";

export default {
  configFile: false,
  logLevel: "error",
  root,
  // Draft.js's helpers (fbjs) expect Node's `global`.
  define: { "process.env.NODE_ENV": JSON.stringify("production"), global: "globalThis" },
  build: {
    outDir: path.join(root, ".output/e2e/fixtures"),
    emptyOutDir: false,
    minify: false,
    lib: {
      entry: path.join(import.meta.dirname, `${name}.jsx`),
      formats: ["iife"],
      name: "Fixture",
      fileName: () => `${name}.js`,
    },
  },
};
