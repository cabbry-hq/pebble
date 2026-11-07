# Agent notes

## Icons

Icons come from `@tabler/icons-react` only (`IconChevronLeft`, `IconCheck`, …), in every surface: the Island, the options page and the popup. Shadcn components follow the same rule (`components.json` sets `iconLibrary: "tabler"`); when one arrives with another icon set, swap its icons for the Tabler equivalents before committing.

## Cards

A card is one flat surface. Its content sits directly on it, grouped by spacing and `border-border` hairlines; a region that needs its own ground (a writing area, a demo) runs full-bleed to the card's edges between hairlines. Controls such as inputs, buttons and the Island keep their own shape.

## File size

A file holds at most 400 lines, so it stays one concern an agent can read whole. Split by what the code is (a view, a hook, a store, a group of e2e steps), each part in its own file beside the others, with the entry point re-exporting what callers already import. oxlint's `max-lines` enforces this in `pnpm check`.

Files that were longer before the limit are listed in `.oxlintrc.json`. Working in one, move the part you touch out into its own file; once the file fits, take it off the list in the same commit.

## Checks

`pnpm check` runs everything a commit should pass: TypeScript 7 (`tsc`), oxlint with type-aware rules (`--deny-warnings`), oxfmt and the unit tests. Format with `pnpm fmt` rather than by hand; it also sorts imports and Tailwind classes. A rule that doesn't fit is turned off in `.oxlintrc.json` with its reason; one deliberate exception gets an `oxlint-disable-next-line` with the reason above it.

- `oxlint --fix` can drop a type assertion that only widened a literal (`"Alt" as ChargeKey` inside `useRef({...})`): run `tsc` after it, and type the value instead of restoring the cast.
- TypeScript 7 ships no JavaScript API. A tool that imports `typescript` needs the 6.x API through an alias (`"typescript": "npm:@typescript/typescript6@^6"`, with 7 under another name); nothing here does today.
