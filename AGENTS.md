# Agent notes

## Icons

Icons come from `@tabler/icons-react` only (`IconChevronLeft`, `IconCheck`, …), in every surface: the Island, the options page and the popup. Shadcn components follow the same rule (`components.json` sets `iconLibrary: "tabler"`); when one arrives with another icon set, swap its icons for the Tabler equivalents before committing.

## Cards

A card is one flat surface. Its content sits directly on it, grouped by spacing and `border-border` hairlines; a region that needs its own ground (a writing area, a demo) runs full-bleed to the card's edges between hairlines. Controls such as inputs, buttons and the Island keep their own shape.
