# Agent notes

## Layout

A pnpm workspace run by Turborepo. `pnpm check`, `pnpm build`, `pnpm test` and `pnpm fmt` at the root run that script in every package; `pnpm dev`, `pnpm zip`, `pnpm e2e` and `pnpm playground` pass through to the extension.

- `packages/app/`: what the extension and the desktop app share (the Island, Settings, onboarding, the word engine, Marks, Rewrites, the words and icons in `public/`). It reaches the platform only through the host (`src/lib/host.ts`), set first thing by each app's entrypoints; nothing in it imports `#imports`, `chrome` or Tauri.
- `apps/extension/`: the browser extension for Chrome and Firefox (WXT), with its own `README.md`, `docs/`, `bench/`, `e2e/` and `store/`. Its own files import as `~/…`; `@/…` is `packages/app/src/` in every app.
- `apps/desktop/`: the Windows, macOS and Linux app (Tauri v2), with its own `README.md`; the plan and its milestones are in `docs/desktop.md`.
- `apps/gnome-extension/`: the GNOME Shell extension the desktop app installs on Linux, with its own `README.md`. Plain JavaScript (GJS), checked by oxlint and `node --test`.
- `apps/sync/`: the Pro sync server (a Cloudflare Worker and D1, deployed with Alchemy), with its own `README.md`. The devices' side is `packages/app/src/lib/sync/`.
- `apps/`, `packages/`: a new app or a shared package gets its own folder and `package.json`.
- At the root: what holds for the whole product (`PRODUCT.md`, `GLOSSARY.md`, `design/`).

## Describing Pebble

Anything written about Pebble for people (posts, Reddit comments, store listings, the landing page, release notes, `PRODUCT.md`) describes spelling by what the writer sees: misspelled words underlined, fixes from a word list on their own computer, picked from the keyboard, nothing sent anywhere. Pitching it as fixing words "by how they sound" (phonetic, sound-alike, "nolij" → "knowledge") is banned: that's the user's call (2026-12-19), because it isn't how Pebble works as a product. The engine does use Double Metaphone as one signal beside edit distance (`packages/app/src/lib/words/engine.ts`). That is a detail for code and its tests, never a selling point.

## Two Islands

The Island is written twice: the extension's in `packages/app/src/components/island/session/` (page events) and the desktop app's in `apps/desktop/src/island/` (field events from Rust, keys in `src-tauri/src/keys.rs`). Both decide the same things: when suggestions show, what a key does, what closes what, how long each wait is. They drifted when a change went to one side only (Marks timing, `keepEdges`, a shared rule only one side used) and when each kept its own copy of a number. Keep them in parity:

- A rule or number both follow lives once, in `packages/app/src/`, and both import it (`lib/marks/timing.ts`, `lib/field/edit.ts`, the `settings` items).
- A change to what one Island does goes to the other in the same commit, or ships with its difference marked.
- A deliberate difference carries a comment where it lives, starting `Differs from the extension:` or `Differs from the desktop app:`, with the reason (what the platform can't do, or the product choice). A difference without one is a bug.

## Icons

Icons come from `@tabler/icons-react` only (`IconChevronLeft`, `IconCheck`, …), in every surface: the Island, the options page and the popup. Shadcn components follow the same rule (`components.json` sets `iconLibrary: "tabler"`); when one arrives with another icon set, swap its icons for the Tabler equivalents before committing.

## Cards

A card is one flat surface. Its content sits directly on it, grouped by spacing and `border-border` hairlines; a region that needs its own ground (a writing area, a demo) runs full-bleed to the card's edges between hairlines. Controls such as inputs, buttons and the Island keep their own shape.

## File size

A file holds at most 400 lines, so it stays one concern an agent can read whole. Split by what the code is (a view, a hook, a store, a group of e2e steps), each part in its own file beside the others, with the entry point re-exporting what callers already import. oxlint's `max-lines` enforces this in `pnpm check`.

The one exception is code copied in as it ships (the beui Motion components in `packages/app/src/components/motion/`), listed in that package's `.oxlintrc.json` so it stays comparable with its source.

## Checks

`pnpm check` runs everything a commit should pass: TypeScript 7 (`tsc`), oxlint with type-aware rules (`--deny-warnings`), oxfmt and the unit tests. Format with `pnpm fmt` rather than by hand; it also sorts imports and Tailwind classes. A rule that doesn't fit is turned off in `.oxlintrc.json` with its reason; one deliberate exception gets an `oxlint-disable-next-line` with the reason above it.

- `oxlint --fix` can drop a type assertion that only widened a literal (`"Alt" as ChargeKey` inside `useRef({...})`): run `tsc` after it, and type the value instead of restoring the cast.
- TypeScript 7 ships no JavaScript API. A tool that imports `typescript` needs the 6.x API through an alias (`"typescript": "npm:@typescript/typescript6@^6"`, with 7 under another name); nothing here does today.
