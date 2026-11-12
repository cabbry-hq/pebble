/** Where the benchmark's files live. Data and runs stay in the cache; only manifests, history and the report are committed. */
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const BENCH = join(ROOT, "bench");
export const CACHE = process.env.PEBBLE_BENCH_CACHE ?? join(homedir(), ".cache", "pebble-bench");
