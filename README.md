# Pebble

A free spell checker and grammar checker for the box you're already typing in, with AI rewrites when you ask for them. It runs in Chrome, Edge, Firefox, and as a desktop app on Windows, macOS and Linux (GNOME and KDE Plasma).

- **Spelling as you type.** Suggestions appear under the word you're typing; Tab picks one. It also offers to finish long words.
- **Grammar underlines.** English grammar mistakes get a line under them, with the fix one key away.
- **On your computer.** Spelling uses a word list inside Pebble, and grammar uses [Harper](https://github.com/Automattic/harper), which runs inside Pebble too. What you type for them never leaves your device, and both work offline.
- **AI rewrites, only when you ask.** Hold <kbd>Alt</kbd> (<kbd>Option</kbd> on a Mac) and Pebble rewrites your text with your own ChatGPT or OpenRouter account. Nothing is sent until you hold or tap the key, and it goes straight to that provider: Pebble has no server.

## Get it

| Where             | Link                                                                                                                                                        |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chrome and Edge   | [Chrome Web Store](https://chromewebstore.google.com/detail/pebble/nhikbdafianplcheebdbbjaleflghndd)                                                        |
| Firefox           | [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/pebble-by-cabbry/)                                                                               |
| Windows and macOS | [cabbry.com/pebble](https://cabbry.com/pebble/)                                                                                                             |
| Linux (GNOME 46 to 50, KDE Plasma 6) | [GitHub releases](https://github.com/cabbry-hq/pebble/releases/latest): `Pebble.deb` for Ubuntu and Debian, `Pebble.AppImage` elsewhere (it needs `libfuse2`) |

Everything is free. [Pebble Pro](https://cabbry.com/pebble/) is a one-time $4.99 that adds per-site Styles, more languages, sync and unlimited Styles and Snippets.

## What goes where

| What                                     | Where it goes                                                                                      |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Words you type, for spelling and grammar | Nowhere. Checked on your device.                                                                   |
| Text you ask to rewrite                  | The AI provider you chose (OpenAI or OpenRouter), with the page's title and site name for context  |
| A Pro license key                        | [Polar](https://polar.sh), to check it, with a name for this install ("Pebble in Chrome on Linux") |
| Language word lists                      | Downloaded from `cdn.jsdelivr.net` when you turn a language on                                     |
| ChatGPT's model list                     | Asks `registry.npmjs.org` for the Codex CLI's latest version number, which that list needs         |
| Update checks (desktop app)              | `github.com`, at start and every 6 hours; versions 0.1.0 and 0.1.1 ask `downloads.cabbry.com`      |
| Pro sync, once you turn it on            | Pebble's sync server (`sync.cabbry.com`), encrypted on your device first: the server can't read it |

The full list is in the [privacy policy](https://cabbry.com/pebble/privacy/). In the code, the requests start in [`packages/app/src/lib/ai/`](packages/app/src/lib/ai/) (AI providers, and the Codex version in `models.ts`), [`lib/pro/polar.ts`](packages/app/src/lib/pro/polar.ts) (Polar), [`lib/words/packs.ts`](packages/app/src/lib/words/packs.ts) (word lists), [`lib/sync/`](packages/app/src/lib/sync/) (sync; the server is [`apps/sync`](apps/sync/)) and [`apps/desktop/src/island/update.ts`](apps/desktop/src/island/update.ts) (updates).

## Build it

You need Node 24 or later and pnpm (`corepack enable` picks the version in `package.json`).

```sh
pnpm install
pnpm dev      # the extension in Chrome, with hot reload
pnpm check    # types, lint, format and unit tests in every package
pnpm build    # every package
pnpm zip      # the extension's store zip, in apps/extension/.output/
```

To load your own build in Chrome, open `chrome://extensions`, turn on Developer mode, choose "Load unpacked" and pick `apps/extension/.output/chrome-mv3`.

Pro is sold through Polar, and a build without Polar settings works fully except for buying Pro (see [`apps/extension/.env.example`](apps/extension/.env.example); the desktop app reads that `.env` too, or its own, [`apps/desktop/.env.example`](apps/desktop/.env.example)).

The desktop app is a [Tauri](https://tauri.app) app and needs Rust as well; see [`apps/desktop/README.md`](apps/desktop/README.md).

## The code

| Folder                                         | What                                                                                                                                                        |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`packages/app`](packages/app)                 | What the extension and desktop app share: the Island (the small bar at your cursor), Settings, onboarding, the word engine, grammar underlines and rewrites |
| [`apps/extension`](apps/extension)             | The browser extension (WXT), with its own [README](apps/extension/README.md), end-to-end tests and benchmark                                                |
| [`apps/desktop`](apps/desktop)                 | The Windows, macOS and Linux app (Tauri v2)                                                                                                                 |
| [`apps/gnome-extension`](apps/gnome-extension) | The GNOME Shell extension the desktop app needs on Linux                                                                                                    |
| [`design`](design)                             | The logo and its sources                                                                                                                                    |

[PRODUCT.md](PRODUCT.md) says who Pebble is for and how it should feel; [GLOSSARY.md](GLOSSARY.md) names its parts. [AGENTS.md](AGENTS.md) holds the conventions the code follows, for people and coding agents alike.

## Help and feedback

- **Something broken or a question:** tell us in [Pebble's Discord](https://discord.gg/QJnDg6dk2x) or open an issue here.
- **Email:** support@cabbry.com
- **A security problem:** see [SECURITY.md](SECURITY.md); please don't open a public issue for it.

Contributions are welcome; [CONTRIBUTING.md](CONTRIBUTING.md) says how.

## License

Pebble is free software under the [GNU General Public License v3.0 or later](LICENSE): you can use, change and share it, and anything you publish that is built from it must stay under the same licence, with its source.

Pebble bundles work by others under their own licences:

- Word frequencies from [FrequencyWords](https://github.com/hermitdave/FrequencyWords) by Hermit Dave, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). `packages/app/public/words/ranked.txt` and `seen.txt` are adaptations of it and stay under CC BY-SA 4.0; see the [NOTICE](packages/app/public/words/NOTICE.txt).
- The English word list from [word-list](https://github.com/sindresorhus/word-list) by Sindre Sorhus, MIT
- Grammar checking by [Harper](https://github.com/Automattic/harper), Apache-2.0
- The [Geist](https://vercel.com/font) font, SIL Open Font License 1.1
- UI components adapted from [shadcn/ui](https://ui.shadcn.com) and [beUI](https://beui.dev), MIT (notices in [`components/ui`](packages/app/src/components/ui/LICENSE) and [`components/motion`](packages/app/src/components/motion/LICENSE))
