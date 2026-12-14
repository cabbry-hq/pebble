import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import * as Effect from "effect/Effect";

// Deploy: `pnpm --filter @pebble/sync deploy` (alchemy deploy --stage production), signed in with
// `pnpm exec alchemy profile edit`. Other stages (`alchemy dev`, `--stage <name>`) get their own
// database and a workers.dev URL, never the domain.
// DOCS: https://alchemy.run/providers (Cloudflare.Worker, Cloudflare.D1.Database, Cloudflare.RateLimit)
function stageName(): string | undefined {
  const at = process.argv.indexOf("--stage");
  if (at !== -1) return process.argv[at + 1];
  const inline = process.argv.find((a) => a.startsWith("--stage="));
  return inline ? inline.slice("--stage=".length) : process.env.ALCHEMY_STAGE;
}
const isProduction = stageName() === "production";

/** One row per Pro key: its encrypted settings (migrations/0001_vaults.sql). */
export const db = Cloudflare.D1.Database("vaults", { migrations: "./migrations" });

export const sync = Cloudflare.Worker("sync", {
  main: "./src/worker.ts",
  domain: isProduction ? "sync.cabbry.com" : undefined,
  env: {
    DB: db,
    // 60 requests a minute per vault, counted per Cloudflare location; no bill and no backing store.
    // `namespaceId` must be unique in the account (Pagerail uses 1001).
    LIMIT: Cloudflare.RateLimit("LIMIT", { namespaceId: 2001, simple: { limit: 60, period: 60 } }),
  },
});

export default Alchemy.Stack(
  "pebble-sync",
  {
    providers: Cloudflare.providers(),
    state: Cloudflare.state(),
  },
  Effect.gen(function* () {
    const worker = yield* sync;
    return { url: worker.url };
  }),
);
