import path from "node:path";

// Bundles the base-ui Dialog fixture for the modal e2e step (see e2e/modal-fixtures.mjs).
const root = path.resolve(import.meta.dirname, "../..");

export default {
  configFile: false,
  logLevel: "error",
  root,
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    outDir: path.join(root, ".output/e2e/fixtures"),
    emptyOutDir: false,
    minify: false,
    lib: {
      entry: path.join(import.meta.dirname, "base-ui-dialog.jsx"),
      formats: ["iife"],
      name: "BaseUiDialog",
      fileName: () => "base-ui-dialog.js",
    },
  },
};
