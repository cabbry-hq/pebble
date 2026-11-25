# TODO

## Know which nudges lead to a purchase

Today nothing leaves the browser, so there's no way to tell whether Tips, the upgrade sheet or the popup's Pro row sell Pro, or which sites matter. Decide whether that's worth a small, opt-in signal.

- **What it would send:** one anonymous event at checkout: which surface opened the sheet (a Tip and its id, the popup, a settings page) and the site's kind (`chat`, `email`, `support`… from `packages/app/src/lib/site-kinds.ts`), never the host, the text or anything typed.
- **Where:** Polar already sees each payment, so the source could ride along with the purchase (if its checkout links take metadata), or go to a tiny endpoint of our own.
- **Decide first:** opt-in or not, what the privacy policy and the store listing say, and whether "nothing leaves your browser" stays true word for word.
- **Then:** tune `THRESHOLDS` and the site list in `packages/app/src/lib/site-kinds.ts` from what actually converts.
