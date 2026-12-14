# Pebble

A browser extension, for Chrome (and Edge and the like) and Firefox, that helps you write in any text field on the web.

- **Candidates.** While you type, a floating Island under the word offers spelling Corrections and Completions. It is local and instant, with no AI.
- **Rewrites.** Hold <kbd>Alt</kbd> until the Island fills and it returns one to three AI rewrites of your selection or the whole field. Let go early to type an Instruction first.

The vocabulary (Island, Candidate, Pick Mode, Charge, Composer, Rewrite…) is defined in [GLOSSARY.md](../../GLOSSARY.md).

## Keys

| Where     | Key                                                                  | Does                                                   |
| --------- | -------------------------------------------------------------------- | ------------------------------------------------------ |
| Typing    | <kbd>Tab</kbd> / <kbd>Shift</kbd>+<kbd>Tab</kbd>                     | Enter Pick Mode, move through Candidates               |
| Pick Mode | <kbd>1</kbd>–<kbd>9</kbd>, <kbd>Enter</kbd>, <kbd>Space</kbd>        | Choose; Space also types the space                     |
| Typing    | <kbd>Esc</kbd>, then <kbd>Esc</kbd> again                            | Dismiss; the second press offers to learn the word     |
| Field     | hold <kbd>Alt</kbd> 1s                                               | Charge: get Rewrites                                   |
| Field     | tap <kbd>Alt</kbd> (or hold it in an empty box)                      | Open the Composer, e.g. to have the AI write something |
| Rewrites  | <kbd>1</kbd>–<kbd>3</kbd>, <kbd>↑</kbd><kbd>↓</kbd>+<kbd>Enter</kbd> | Apply (undo with <kbd>Ctrl</kbd>+<kbd>Z</kbd>)         |
| Rewrites  | type anything, or press <kbd>Alt</kbd>                               | Refine them with an Instruction                        |
| Anywhere  | <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Shift</kbd>+<kbd>.</kbd>           | Turn off/on for this site                              |

Tab, Esc and the toggle can be rebound on the options page. The Charge key and its length are there too.

## Models

- **ChatGPT**: sign in from the options page. This uses the Codex CLI's OAuth client through [`@openai-oauth`](https://github.com/EvanZhouDev/openai-oauth): the extension watches its own sign-in tab for the `localhost:1455` redirect, so no helper extension is needed. It is unofficial, and OpenAI can change or block it.
- **OpenRouter**: paste an API key and pick any model that supports structured output.

Calls are made from the background service worker with the Vercel AI SDK.

## Develop

```sh
pnpm install
pnpm dev          # Chrome with the extension loaded, hot reload
pnpm test         # bench unit tests (the word engine's and the rest live in packages/app)
pnpm build && pnpm e2e words pages   # real-browser checks, screenshots in .output/e2e/
pnpm e2e ai       # also hits ChatGPT using your ~/.codex/auth.json (throwaway profile)
pnpm build:firefox && pnpm e2e:firefox   # the same build in a real Firefox (needs geckodriver), screenshots in .output/e2e-firefox/
pnpm words        # rebuild packages/app/public/words/ from the frequency list
```

### Layout

This app's own code imports as `~/…`; `@/…` is the code it shares with the desktop app, in `packages/app/src/`.

```
src/entrypoints/background.ts   the shared services (word engine, Marks, sign-in) behind messages; streaming Rewrites (port)
src/entrypoints/content/        mounts the Island in a shadow root, lazily on first focus
src/entrypoints/docs-page.content.ts  Google Docs only: a script in the page's own world, there before Docs starts
src/entrypoints/options|onboarding/  the shared Settings and onboarding, mounted
src/entrypoints/popup/          the toolbar popup (this site on/off, Style here)
src/lib/chrome-host.ts          the shared code's host: chrome.storage, messages, tabs
src/lib/sync.ts, here.ts        the browser's sync; what the popup asks the page
src/lib/awake.ts                keeps the background running through a wait

packages/app/src/components/island/  use-island.ts (state machine), Island.tsx (views + morph), IslandKeys.tsx (TanStack Hotkeys scopes)
packages/app/src/lib/words/engine.ts Corrections/Completions: weighted edit distance + Double Metaphone over a frequency-ranked list
packages/app/src/lib/field/          inputs, textareas, contenteditable: word at caret, caret geometry, undoable replace
packages/app/src/lib/ai/             providers, model lists, Rewrites stream
packages/app/src/lib/sites/          what one site needs that the general behaviour gets wrong, a file per site
packages/app/src/lib/docs/           Google Docs: the document as a Field (its text from Docs, its place from Docs' drawing)
```

### Notes for the shadow root

- The Island is itself a `popover="manual"` element, so it sits in the top layer above every z-index. Being the popover, rather than sitting inside one, is also what lets its `backdrop-filter` see the page.
- `rem` is rewritten to `px` at build time (`wxt.config.ts`), so host pages with `html { font-size: 62.5% }` can't shrink the UI.
- `@font-face` doesn't work inside shadow roots, so the Island's Geist is added to the page through the FontFace API under a private family name. The font bytes and the Island's CSS are inlined into `content.js`, so a page never loads a `chrome-extension://` URL and nothing is web-accessible (sites can't probe for the extension). The one page told that Pebble is there is a Google Docs document: Docs gives its text only to an extension that names itself (`docs-page.content.ts`).
- Build targets are Chrome 123+ and Firefox 140+ (`TARGETS` in `wxt.config.ts`). Older Chrome targets made the CSS minifier drop the unprefixed `backdrop-filter`.

### Firefox

One codebase and one Manifest V3 for both browsers; `wxt.config.ts` adds Firefox's own keys (the add-on id, the oldest version, the data declaration). Where the two differ:

- **The background rests sooner.** Firefox stops a background that goes 30 s without an event or an API call, even with a reply still owed, and what it was waiting for is lost. Anything that waits on a person or a model holds it up with `stayAwake()` (`src/lib/awake.ts`): the ChatGPT sign-in and Rewrites do.
- **Files are closed.** Firefox lets no Manifest V3 extension into `file:` pages, and has no switch for it. The popup says so (`file-closed` in `here.ts`).
- **Which browser this is.** Extension code asks `import.meta.env.FIREFOX`; shared code asks `browserName()` from the host, for wording such as "Sync across Firefox".
- **The e2e drives geckodriver**, since Playwright's Firefox can't load an add-on. `NET=1 pnpm e2e:firefox` adds a sign-in that outlasts the background's rest and a real Rewrite.

`pnpm zip:firefox` makes two files in `.output/`: `pebble-<version>-firefox.zip` to upload, and `pebble-<version>-sources.zip` for Mozilla's reviewers, who build the add-on themselves and compare. They need Node 24 and pnpm 12, then:

```sh
pnpm install --frozen-lockfile
pnpm --filter @pebble/extension zip:firefox
```

Make the zips from a clean checkout. Tailwind reads every file under `apps/extension/` that git doesn't ignore for class names, so a stray file there changes the stylesheet, and the reviewers' build no longer matches. The sources zip carries `.env` too (Polar's ids, which the built add-on shows anyway).

### Releases

Raising `version` in `package.json` on master ships it: `.github/workflows/extension-release.yml` runs `pnpm check`, makes both zips from that commit, and sends them to the Chrome Web Store (API v2, as a service account) and to Firefox Add-ons (with the sources zip). Each store is its own job, and once a store takes the version its job tags `extension-v<version>-chrome` or `-firefox` on the commit sent; `extension-v<version>` follows once both have it, and a version with that tag is never sent again. A run sends a version only to the stores without their tag, so after one store fails, "Re-run failed jobs" (or a new run by hand after a fix) sends it to that store alone, and the store that has it already isn't asked again (it would refuse the version). A run stops if any of Pro's build settings (the `WXT_POLAR_*` secrets) is empty, since the zips would have Pro turned off. Only master ships: run by hand (Actions → Extension release → Run workflow), it's a trial that checks and zips the branch chosen and keeps the zips as the run's artifacts, unless "publish" is ticked on master. Both stores still review a version before it reaches anyone. The secrets it needs are listed at the top of the workflow.

Word data: FrequencyWords (CC BY-SA 4.0) and word-list (MIT). See `packages/app/public/words/NOTICE.txt`.
