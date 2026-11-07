# Pebble

A browser extension that helps while typing in any web text field: local spelling corrections and completions for each word, and AI rewrites of the text on request.

## Surfaces

**Island**:
The single floating container that follows the caret and changes shape for each job: a bar of Candidates, the Charge meter, the Composer, or a list of Rewrites.
_Avoid_: Pill, popup, bar, tooltip

**Field**:
The web page's text input, textarea or contenteditable region the writer is typing in.
_Avoid_: Input, editor, textbox

## Word help (local, no AI)

**Candidate**:
One suggested word offered for the word at the caret, either a Correction or a Completion.
_Avoid_: Suggestion, option

**Correction**:
A Candidate that replaces a likely misspelling, including words spelled the way they sound.
_Avoid_: Fix, autocorrect

**Completion**:
A Candidate that finishes the word the writer has started.
_Avoid_: Autocomplete, prediction

**Mark**:
An underline under a word or phrase Pebble thinks is wrong: red for a misspelling, amber for a grammar slip. Drawn over the page, never in the Field. Pointing at a Mark, or moving the caret into it, opens its fixes as Candidates; Esc there ignores it for the rest of the visit.
_Avoid_: Squiggle, highlight, error, lint

**Grammar Fix**:
A Candidate that fixes a grammar slip a Mark points at ("their is" → "there is"). It may replace more than one word, or remove words ("the the" → "the"). The Island shows Grammar Fixes after a short label naming the kind of slip ("Verb form", "Repeated word", "Wrong word").
_Avoid_: Suggestion, lint, correction

**Pick Mode**:
The state, entered on purpose by the writer, in which the Island owns the keyboard so a Candidate can be chosen. Outside it, Candidates are only shown.
_Avoid_: Selection mode, focus mode

**Snippet**:
Text saved under a short name. Typing `;name` at the start of a word offers the text as a Candidate; picking it replaces `;name`.
_Avoid_: Shortcut, macro, template, text expansion

**Personal Word List**:
Words the writer has taught the extension, which are never flagged as misspellings and rank higher as Candidates.
_Avoid_: User dictionary, custom words

## AI help

**Charge**:
Holding the Charge key while the Island fills up. A full Charge sends a request for Rewrites, and releasing early opens the Composer. In an empty Field there is nothing to rewrite, so the Charge key always opens the Composer.
_Avoid_: Long-press, hold-to-trigger

**Target Text**:
The text a request rewrites: the selection in the Field if there is one, otherwise the whole Field.
_Avoid_: Input, content, prompt

**Rewrite**:
One AI-generated replacement for the Target Text. A request returns several.
_Avoid_: Output, result, completion, AI suggestion

**Composer**:
The Island in its text-entry shape, where the writer types an Instruction.
_Avoid_: Prompt box, chat input

**Instruction**:
A one-off request the writer types in the Composer, applied on top of the Style.
_Avoid_: Custom prompt, user prompt

**Style**:
A named set of standing directions for Rewrites (Casual, Professional…). One is the default; a site can have its own (Pro); Tab in the Composer switches between them for one request. Styles replaced the single System Prompt, which became the Default Style.
_Avoid_: System Prompt, preset, tone, persona

## Pebble Pro

**Pebble Pro**:
The one-time purchase that lifts the free limits (two Styles, three Snippets) and adds Styles per site, Language Packs and sync. Everything else stays free.
_Avoid_: Premium, subscription, plan

**Language Pack**:
A downloaded word list that lets Pebble suggest words in a language next to English. Pebble uses the language the site or the Field says it's in.
_Avoid_: Dictionary, locale

**Tip**:
A short card on a page about a feature that would help right there, shown after the writer finishes something (a Rewrite used, a Field left). Rare by rule: none in the first day, days apart, each one once (once more if turned down), and off with one switch.
_Avoid_: Nudge, popup, modal, notification
