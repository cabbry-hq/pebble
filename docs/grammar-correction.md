# Grammar correction: how it works today

A snapshot of the current behaviour, written to talk through refinements. It
describes what the code does, not what it should do. Numbers are the values in
the code as of this writing.

## 1. Where grammar comes from

| Language      | Rules (Harper)                   | Pebble's own model                     | Notes                                                                           |
| ------------- | -------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------- |
| English       | On by default (`grammarEnabled`) | Off by default (`grammarModelEnabled`) | With both on, a model Mark that overlaps a Harper Mark is dropped: Harper wins. |
| Spanish       | None                             | Off by default (same setting)          | The model is Spanish's only grammar check.                                      |
| Anything else | None                             | None                                   | Spelling only, if a pack covers it.                                             |

- **Harper** runs in the background worker. Only mistake-type rules are kept
  (agreement, wrong word, repeated word, typo, word choice, and a few extras
  like "its/it's"). Style, readability and formatting advice is dropped, plus
  13 rules that misfired on normal writing (`OFF` in `src/lib/marks/grammar.ts`).
- **English variant** (`englishVariant`, default "auto") picks US, UK,
  Australian, Canadian or Indian rules: from the page, then the browser.
- **The model** (English: mixed-up words and verb agreement; Spanish: mixed-up
  words, accents, gender/number, verb agreement) checks one sentence at a
  time and remembers the last 400 sentences, so only the changed sentence
  runs again.
- **Spelling and grammar on the same words**: the spelling Mark wins, and the
  grammar Mark there is dropped.
- A grammar Mark with no fix to offer is never shown. Each shows at most 4 fixes.

### The language decision

The text's language is detected first. If the detector is sure (60% or more
of the text), that language is used. Otherwise the field's `lang` attribute
decides. If neither gives an answer, spelling is checked against every
installed language at once, and **no grammar** is checked (grammar needs one
language).

## 2. The cycle

1. **Focus a field.** Pebble starts following it. If it already has text, it
   is checked straight away.
2. **Type.** Each keystroke:
   - shifts the existing underlines along with the edit, and drops any
     underline the edit touched (typing a space or punctuation right next to
     an underline leaves it alone);
   - restarts a **450 ms** timer.
3. **Pause for 450 ms.** The whole text (or the 20,000 characters around the
   caret, for longer text) is sent for checking.
4. **Underlines appear.** Spelling is red, grammar is amber. The line style is
   a setting (`markStyle`: line, wavy, dots or tint). New underlines draw in;
   ones already shown stay put.
   - If you typed in the last 2 seconds, an underline on the word the caret
     is in is held back until the next pause, so a word isn't flagged while
     it's half-typed.
   - Chrome's own red squiggles are turned off in that field while Pebble is
     underlining it, and turned back on afterwards.
5. **Open help for an underline**, by pointer or caret (section 3). The Island
   shows:
   - an amber label for the kind of slip ("Verb form", "Wrong word", "a or an",
     "Repeated word", "Accent", "Gender or number"…), then a divider;
   - the fixes as a row of numbered choices. A fix that removes the words
     (a repeated "the the") reads **Remove**.
   - For screen readers, the list is named with the label plus Harper's
     one-line explanation. The explanation is not shown on screen.
6. **Apply a fix** (click, Enter, digit or Space; section 4). The underlined
   words are replaced with the fix and the Island closes. That edit removes the
   underline, and the next 450 ms pause checks the text again.
7. **Or dismiss it** with Esc. The underline goes away and Pebble won't
   underline the same slip (same kind, same words, same reason) again on this
   page until it reloads, in any field on that page.

## 3. Opening help

### By pointer (mouse or pen; touch never does this)

| What you do                           | What happens                                                                              |
| ------------------------------------- | ----------------------------------------------------------------------------------------- |
| Move over an underline                | It darkens at once.                                                                       |
| Rest on it for **60 ms**              | The Island opens under the underline's first line. Moving across quickly doesn't open it. |
| Move from the underline to the Island | The Island stays while you're on it.                                                      |
| Move off both                         | It closes **300 ms** later, unless you come back first.                                   |
| Move onto another underline           | That one's help replaces it after 60 ms.                                                  |

While help is open **by pointer**, the keyboard stays with the page: Tab,
Shift+Tab and Enter do what they normally do, because your hands are on the
mouse. **Esc is the exception:** it still dismisses the underline, even
though the caret may be somewhere else entirely.

### By caret (keyboard, or a click in the text)

| What you do                                                        | What happens                                                                                                              |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Move the caret into an underlined span (arrows, Home/End, a click) | The Island opens for it. Caret moves within 150 ms of typing are ignored, so typing through an underline doesn't open it. |
| Click on an underline whose help is already open by pointer        | The help switches to caret mode, and the keyboard now drives it (below).                                                  |
| Move the caret out of the span                                     | The Island closes.                                                                                                        |

### What blocks or ends help

- Help never covers the Composer, Rewrites or a Charge in progress.
- **Typing anything** closes help for an underline (pointer or caret). After
  the usual 280 ms pause, the word at the caret gets its own spelling
  Candidates instead.
- Pressing anywhere outside the Island and the field closes it. Pressing
  inside the field moves the caret, which follows the rules above.
- Focus leaving the field closes it.

## 4. Keyboard and mouse, once help is open

### Opened by caret

| Key       | Before Pick Mode                                                                                                                    | In Pick Mode                                                                                                         |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Tab       | Enters Pick Mode on the first fix (or the second, if the first was already selected)                                                | Next fix, looping from the last back to the first                                                                    |
| Shift+Tab | Enters Pick Mode on the last fix                                                                                                    | Previous fix, looping round                                                                                          |
| → / ←     | Moves the caret in the text (and so can close help)                                                                                 | Next / previous fix                                                                                                  |
| 1–9       | Types the digit                                                                                                                     | Applies that fix                                                                                                     |
| Enter     | Applies the first fix **only if** "Select the first suggestion" (`autoSelectFirst`, off by default) is on; otherwise a normal Enter | Applies the highlighted fix                                                                                          |
| Space     | Types a space                                                                                                                       | Applies the highlighted fix **without** adding a space (spelling Candidates add one; grammar Marks sit mid-sentence) |
| Esc       | Dismisses the underline (see the cycle, step 7)                                                                                     | Leaves Pick Mode, help stays open                                                                                    |
| A letter  | Types it, which closes help                                                                                                         | Leaves Pick Mode, types it, help closes                                                                              |

Tab and Esc are rebindable (Options → Keyboard). A site rule (`noKeys`) can
hand Tab and Esc back to a site that needs them, such as a spreadsheet.

### Opened by pointer

| Action                                | Result                                                            |
| ------------------------------------- | ----------------------------------------------------------------- |
| Click a fix                           | Applies it. Clicking the Island never takes focus from the field. |
| Tab, Shift+Tab, Enter, digits, arrows | Go to the page as normal                                          |
| Esc                                   | Dismisses the underline                                           |

### Esc twice: "Learn this word"

After Esc dismisses help, a second Esc within **2.5 s**, with the caret still
on the same word, offers to add the word to your personal dictionary
(Enter learns it, Esc closes). This is built for spelling. For a grammar
underline it only triggers when the underline is a single word with the caret
in it, and then it offers to "learn" a correctly spelled word.

## 5. Timing at a glance

| What                                            | Value                  | Where                                                         |
| ----------------------------------------------- | ---------------------- | ------------------------------------------------------------- |
| Pause before checking                           | 450 ms                 | `CHECK_AFTER_MS`, `src/lib/marks/controller.ts`               |
| Hold back the underline on the word being typed | 2 s after the last key | `runCheck`, same file                                         |
| Pointer rest before help opens                  | 60 ms                  | `HOVER_MS`                                                    |
| Grace period to reach the Island                | 300 ms                 | `LEAVE_MS`                                                    |
| Caret moves ignored after typing                | 150 ms                 | `onCaret`                                                     |
| Pause before Candidates for the typed word      | 280 ms                 | `SETTLE_MS`, `src/components/island/session/page-events.ts`   |
| Second-Esc window for Learn                     | 2.5 s                  | `LEARN_WINDOW_MS`, `src/components/island/session/actions.ts` |
| Longest text checked whole                      | 20,000 characters      | `MAX_CHECK`                                                   |

## 6. Settings involved

| Setting                                         | Default | Effect                                                          |
| ----------------------------------------------- | ------- | --------------------------------------------------------------- |
| Underline mistakes (`marksEnabled`)             | On      | All underlines, spelling and grammar                            |
| Grammar (`grammarEnabled`)                      | On      | Grammar underlines (English rules; Spanish needs the model too) |
| Pebble's grammar model (`grammarModelEnabled`)  | Off     | Adds the model in English; the only Spanish grammar             |
| English variant (`englishVariant`)              | Auto    | Which country's rules Harper follows                            |
| Underline style (`markStyle`)                   | Line    | Line, wavy, dots or tint                                        |
| Select the first suggestion (`autoSelectFirst`) | Off     | Enter takes the first fix without Tab                           |

## 7. Rough edges noticed while writing this

For the refinement talk; none of these has been changed.

- Esc dismisses a pointer-opened underline even when the caret is elsewhere,
  and it swallows that Esc (a page dialog wouldn't get it).
- A dismissed slip is hidden page-wide until reload, then comes back. Nothing
  is remembered across visits, and there's no way to undo a dismissal.
- The "Learn this word" offer can appear for a single-word grammar underline.
- Harper's explanation is only read out by screen readers; sighted writers
  see just the short label.
- When the text's language isn't clear, no grammar is checked at all, and
  Chrome's detector calls most single short sentences unclear. "I think their
  is a problem here." and "This is a example of it." both came back as 100%
  English but not reliable, so neither got a grammar underline in a field
  without a `lang` attribute. A longer text with the same mistake did.
- Typing anywhere closes help for an underline, even one far from the caret
  that was opened by pointer.
- With the model on, Harper and the model never both speak about the same
  words: Harper's Mark always wins, even when the model's fix is better.
