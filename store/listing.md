# Chrome Web Store listing

Everything the developer dashboard asks for, in the order its tabs ask. Images
are in this folder; rebuild them with `pnpm build && node store/capture.mjs`
(screenshots 3–5 make real AI requests with your `~/.codex/auth.json`).

## Package

- Upload the zip from `pnpm zip` (`.output/pebble-<version>-chrome.zip`).
- The version comes from `package.json`. It is `0.0.0` today; set a real one (say `1.0.0`) before the first upload. Every later upload needs a higher number.

## Store listing tab

| Field                  | Value                                                                                                                 |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Name                   | Pebble (from the manifest)                                                                                            |
| Summary                | Spelling help while you type on any site, plus AI rewrites on a held key. (from the manifest, 132 characters at most) |
| Category               | Productivity › Tools                                                                                                  |
| Language               | English                                                                                                               |
| Store icon             | `icon-128.png` (the same file as `public/icon/128.png`: 96 px artwork inside 16 px of transparent padding)            |
| Screenshots            | `screenshot-1.png` … `screenshot-5.png`, 1280×800, in that order                                                      |
| Small promo tile       | `promo-small-440x280.png`                                                                                             |
| Marquee promo tile     | `promo-marquee-1400x560.png` (only used if the store features Pebble)                                                 |
| Homepage / support URL | Optional. The GitHub repo works for both.                                                                             |

### Description

```
Pebble fixes your writing in the box you're already typing in: emails, chats, comments, docs and forms on any site.

SPELLING AS YOU TYPE
Suggestions appear under the word you're typing. Press Tab to pick one and Enter to put it in, or press its number. Pebble understands words spelled the way they sound, so "fizics" finds "physics" and "nolij" finds "knowledge". It also finishes long words for you.
Spelling runs on a word list inside the extension. It's instant, it works offline, and what you type never leaves the page.

AI REWRITES WHEN YOU ASK
Hold Alt in a text box and Pebble rewrites what you've written: fixed spelling, grammar and punctuation, in your own voice. You get up to three versions, with the words each one changed marked. Press a number to use one.
Tap Alt instead to say what you want first: shorter, friendlier, more formal, or "write a thank-you note" in an empty box.
Rewrites use your own account: sign in with ChatGPT, or paste an OpenRouter key and pick a model. Nothing is sent until you hold or tap the key.

MADE FOR THE KEYBOARD
Every action has a key, and you can change them. Turn Pebble off for any site with Ctrl+Shift+. (Cmd+Shift+. on a Mac), or from the toolbar.

Pebble never adds underlines, sidebars or panels to the page. It shows one small bar at your cursor and gets out of the way when you don't need it.
```

## Privacy practices tab

**Single purpose**

```
Pebble helps people write in text fields on websites: it suggests spelling corrections while they type and, when they ask, rewrites their text with an AI model from their own account.
```

**Permission justifications**

| Permission                                           | Justification                                                                                                                                                                                                            |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `storage`                                            | Saves the user's settings, personal word list, recent instructions and AI sign-in on their device.                                                                                                                       |
| `tabs`                                               | Opens the welcome page after install and the ChatGPT sign-in page, notices when sign-in finishes in that tab and closes it, and reads the current tab's address so the toolbar button can turn Pebble off for that site. |
| Host permission (content script on all sites)        | Spelling suggestions and rewrites work in any text field the user types in, so the script that shows them runs on every site. It reads only the field being typed in.                                                    |
| `https://chatgpt.com/*`, `https://auth.openai.com/*` | Signing in with the user's ChatGPT account and sending their text to it when they ask for a rewrite.                                                                                                                     |
| `https://openrouter.ai/*`                            | Listing OpenRouter models and sending the user's text to the model they chose, when they ask for a rewrite.                                                                                                              |

**Remote code:** No, I am not using remote code. (All code is in the package; the AI providers return text only.)

**Data usage** (tick these and nothing else)

- **Personally identifiable information:** the email address of the ChatGPT account, read from the sign-in token, shown on the settings page and stored on the device.
- **Authentication information:** the ChatGPT sign-in tokens or the OpenRouter key, stored on the device and sent only to that provider.
- **Website content:** the text in the field (or the selection) is sent to the user's chosen AI provider when they hold or tap the Charge key. Spelling suggestions never send anything.

Then tick all three certifications: no selling or transferring data to third parties outside the approved uses, no use or transfer for purposes unrelated to the single purpose, and no use or transfer to determine creditworthiness or for lending.

**Privacy policy URL:** required because Pebble handles the data above. Host the text below anywhere public (a GitHub Pages page, a gist or a repo file) and paste its URL.

## Privacy policy (draft to host)

```
Pebble privacy policy

Pebble is a browser extension that helps you write in text fields. This policy covers what it does with your data.

What stays on your device
Spelling suggestions are made inside the extension from a built-in word list. The words you type for them are never sent anywhere. Your settings, personal word list, recent instructions and AI sign-in (ChatGPT tokens and email address, or your OpenRouter key) are kept in your browser's extension storage on your device.

What is sent, and only when you ask
When you hold or tap the rewrite key, Pebble sends the text in the field you're typing in (or just your selection), any instruction you typed, and the page's title and site name (for context) to the AI provider you chose: OpenAI (when you sign in with ChatGPT) or OpenRouter. They return rewrites, which Pebble shows you. Their own privacy policies cover what they do with it.

What the developer receives
Nothing. Pebble has no server, no analytics and no tracking. It doesn't sell, share or transfer your data to anyone.

Removing your data
Sign out or clear your OpenRouter key on Pebble's settings page, or remove the extension to delete everything it stored.

Contact
<your contact email or the repo's issues page>
```
