# Pebble sync

Pebble Pro's sync server: a Cloudflare Worker at `https://sync.cabbry.com` with a D1 database. It keeps one vault per Pro key, the writer's words, Styles, Snippets and settings, encrypted on their device before they're sent. There are no accounts: each device derives everything from the Pro key it already has (`packages/app/src/lib/sync/keys.ts`):

- the vault's id, which names it in the URL;
- a write token, which the server keeps only as a SHA-256 hash, set by the vault's first write;
- an AES-GCM key, which never leaves the device.

So the server holds ciphertext it can't read, and it can't work out the Pro key or the encryption key from what it's sent.

## The API

| Request                                    | Answer                                                                               |
| ------------------------------------------ | ------------------------------------------------------------------------------------ |
| `GET /v1/vaults/:id`                       | `200 { version, data }`, or `404` before the first write                             |
| `PUT /v1/vaults/:id` with `{ base, data }` | `200 { version }`, or `409 { version, data }` when another device wrote since `base` |
| `DELETE /v1/vaults/:id`                    | `204`                                                                                |

Every request carries `Authorization: Bearer <token>`. `data` is base64, at most 400 KB. A vault takes 60 requests a minute (Cloudflare's rate limiter). Answers allow any origin, so the extension calls it without a host permission. `src/handler.ts` is the logic, tested in `src/handler.test.ts` against an in-memory store; `src/worker.ts` binds it to D1.

The device's side (`packages/app/src/lib/sync/`) reads the vault, merges setting by setting (what changed on one side wins; when both changed, words, Styles, Snippets and the per-site lists merge item by item and other settings go to the later change; a device's first sync joins its words, Styles and Snippets with the vault's), and writes back with the version it read. A `409` means another device got there first: it reads again and merges.

## Deploy

```sh
pnpm exec alchemy profile edit        # once: sign in to Cloudflare
pnpm --filter @pebble/sync deploy     # alchemy deploy --stage production
```

`alchemy.run.ts` declares the database (`migrations/` runs on deploy), the rate limiter and the Worker, and gives the production stage its domain. Any other stage (`--stage <name>`, or `pnpm --filter @pebble/sync dev`) gets its own database and a `workers.dev` URL; point a build at it with `WXT_SYNC_URL`.
