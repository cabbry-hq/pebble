# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

People writing in text fields on the web: emails, chats, comments, docs and forms. They want spelling and phrasing fixed in place without moving to a separate editor. The first user is the author, who uses it for their own writing and is not dyslexic. Pebble is published on the Chrome Web Store and Firefox Add-ons, and as a desktop app for Windows, macOS and Linux (GNOME and KDE Plasma), where it sits next to Grammarly-style spelling and AI writing tools.

## Product Purpose

Help someone write well in whatever Field they are already typing in.

- **Candidates:** local and instant, with no AI. Corrections fix a misspelled word; Completions finish the word being typed.
- **Marks:** local underlines under misspelled words and, in English, grammar slips ("their is", "he go"). Pointing at one, or moving the caret into it, opens its fixes in the Island.
- **Rewrites:** AI-generated, requested on demand by holding a key.

Success means the writer fixes a word or a sentence without leaving the keyboard or the page.

## Positioning

- **One floating Island follows the caret** and changes shape for each job: Candidates, the Charge meter, the Composer, or Rewrites. It never adds sidebars or panels. Marks are the one thing drawn in the text, and they are drawn over the page, never written into the Field.
- **Spelling is local** (a frequency-ranked word list on the computer), so it is instant and private. Never pitch it as matching words by sound (see `AGENTS.md`, Describing Pebble).
- **Grammar is local too**: Harper (Apache-2.0, WebAssembly) checks English in the background worker, so nothing is sent anywhere. English spelling and grammar are free; other languages need a Language Pack (Pro).
  - Grammar is English only. Other languages get spelling, no grammar. Pebble's own grammar models were tried and set aside for v1.
- **AI comes only on a deliberate hold of the Charge key** (Alt): a full Charge returns Rewrites, and a tap opens the Composer. The writer brings their own model (ChatGPT sign-in or an OpenRouter key).

## Operating Context

- **Runs on:** Chrome, Edge and other Chromium browsers (123+) and Firefox 140+, one Manifest V3 extension for both; and the desktop app on Windows, macOS and Linux (GNOME 46 to 50 and KDE Plasma 6, on Wayland).
- **Where it shows:** in the extension, inside any site's text input, textarea or contenteditable, mounted in a shadow root; in the desktop app, at the caret of the text box in any app.
- **Keyboard-first:**
  - Tab enters Pick Mode.
  - Moving the caret into a Mark opens its fixes (Grammarly opens them only on hover).
  - 1–9 or Enter choose a Candidate.
  - Hold Alt to Charge.
- **Settings:** an options page, and the toolbar popup, which turns Pebble off for a site; in the desktop app, Settings and the tray menu, which turns it off for an app.

## Capabilities and Constraints

- The vocabulary is defined in GLOSSARY.md (Island, Field, Candidate, Correction, Completion, Mark, Grammar Fix, Pick Mode, Charge, Composer, Rewrite, Instruction, Style, Snippet, Pebble Pro, Language Pack, Tip).
- Store icon rules apply: 128×128 PNG, 96×96 artwork inside 16px transparent padding, readable on light and dark backgrounds, at 16px in the toolbar, and with no border or heavy shadow.
- **Name: Pebble** (renamed from the working title "Dyslexia" on 2026-11-05).

## Brand Commitments

The icon is a white pebble floating over its own shadow on a soft blue square, drawn to feel like the Island. The old blue (#1B42E2) tile with a capsule and caret is retired.

## Evidence on Hand

- Word data: FrequencyWords (CC BY-SA 4.0) and word-list (MIT); see `packages/app/public/words/NOTICE.txt`.
- There are no users, testimonials, ratings or press yet. Don't invent any.

- Performance: Marks cost about 2 ms of main-thread work per keystroke on a 4,500-character field with 240 Marks (headless Chromium, 2026-11-07). Checking runs in the background worker, after a pause in typing.

## Product Principles

- Stay in the writer's flow: help appears at the caret and leaves when it isn't needed.
- Local first: word help never needs the network; AI is opt-in, one hold at a time.
- Keyboard before mouse: every action has a key.
- One surface that changes shape, not many surfaces.
