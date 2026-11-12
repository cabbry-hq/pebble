# Pebble

A Chromium extension that helps you write in any text field on the web.

- **Candidates.** While you type, a floating Island under the word offers spelling Corrections (including sound-alike spellings like "nolij" → "knowledge") and Completions. It is local and instant, with no AI.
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
pnpm test         # word engine + diff unit tests
pnpm build && pnpm e2e words pages   # real-browser checks, screenshots in .output/e2e/
pnpm e2e ai       # also hits ChatGPT using your ~/.codex/auth.json (throwaway profile)
pnpm words        # rebuild public/words/ from the frequency list
```

### Layout

```
src/entrypoints/background.ts   word engine host, ChatGPT sign-in, streaming Rewrites (port)
src/entrypoints/content/        mounts the Island in a shadow root, lazily on first focus
src/entrypoints/options|popup/  settings (shadcn on Base UI)
src/components/island/          use-island.ts (state machine), Island.tsx (views + morph), IslandKeys.tsx (TanStack Hotkeys scopes)
src/lib/words/engine.ts         Corrections/Completions: weighted edit distance + Double Metaphone over a frequency-ranked list
src/lib/field/                  inputs, textareas, contenteditable: word at caret, caret geometry, undoable replace
src/lib/ai/                     providers, model lists, Rewrites stream
```

### Notes for the shadow root

- The Island is itself a `popover="manual"` element, so it sits in the top layer above every z-index. Being the popover, rather than sitting inside one, is also what lets its `backdrop-filter` see the page.
- `rem` is rewritten to `px` at build time (`wxt.config.ts`), so host pages with `html { font-size: 62.5% }` can't shrink the UI.
- `@font-face` doesn't work inside shadow roots, so the Island's Geist is added to the page through the FontFace API under a private family name. The font bytes and the Island's CSS are inlined into `content.js`, so a page never loads a `chrome-extension://` URL and nothing is web-accessible (sites can't probe for the extension).
- Build targets are Chrome 123+. Older targets made the CSS minifier drop the unprefixed `backdrop-filter`.

Word data: FrequencyWords (CC BY-SA 4.0) and word-list (MIT). See `public/words/NOTICE.txt`.
