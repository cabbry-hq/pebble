# Contributing to Pebble

Thanks for helping. Bug reports, ideas and pull requests are all welcome.

## Reporting a problem

Tell us in [Pebble's Discord](https://discord.gg/QJnDg6dk2x) or open an issue. The things that help most:

- where it happened: the site (or the desktop app you were typing in), and the browser or system;
- what you typed or did, and what you expected;
- a screenshot or a short recording, if you can. Leave out anything private you typed.

## Making a change

1. For anything bigger than a small fix, open an issue or ask in Discord first, so we can agree on the shape before you spend time on it.
2. `pnpm install`, then `pnpm dev` runs the extension in Chrome with hot reload.
3. Before you open the pull request, run `pnpm fmt` and `pnpm check`. `check` runs types, lint (with type-aware rules), formatting and the unit tests in every package, and a pull request should pass it.

The conventions the code follows are in [AGENTS.md](AGENTS.md): files of at most 400 lines, Tabler icons only, and how cards are built. The words for Pebble's parts (Island, Candidate, Mark, Rewrite…) are in [GLOSSARY.md](GLOSSARY.md); please use them in code and text.

## Tests

- `pnpm check` for unit tests.
- `pnpm build && pnpm e2e words pages` in `apps/extension` for the real-browser checks (screenshots land in `apps/extension/.output/e2e/`).

The AI steps of the end-to-end tests need an account of your own; see [`apps/extension/.env.example`](apps/extension/.env.example).
