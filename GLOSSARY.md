# Dyslexia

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

**Pick Mode**:
The state, entered on purpose by the writer, in which the Island owns the keyboard so a Candidate can be chosen. Outside it, Candidates are only shown.
_Avoid_: Selection mode, focus mode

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
A one-off request the writer types in the Composer, applied on top of the System Prompt.
_Avoid_: Custom prompt, user prompt

**System Prompt**:
The writer's standing directions for every request for Rewrites, edited in settings.
_Avoid_: Preset, base prompt
