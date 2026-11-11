# Chrome Web Store listing

Everything the developer dashboard asks for, in the order its tabs ask. Images
are in this folder; rebuild them with `pnpm build && node store/capture.mjs`
(screenshot 4 makes a real AI request with your `~/.codex/auth.json`).

Lines marked **[Polar]** describe Pro payments through Polar, which isn't built
yet (the code still uses ExtensionPay). Re-check each one when the swap lands.

## Package

- Upload the zip from `pnpm zip` (`.output/pebble-1.0.0-chrome.zip`).
- The version comes from `package.json`: `1.0.0` for the first upload. Every later upload needs a higher number.
- **Before upload [Polar]:** the Polar license swap must land; drop the extensionpay.com content script (`src/entrypoints/extpay.content.ts`); add `https://api.polar.sh/*` to `host_permissions` if the fetch needs it; re-check the data-usage answers.

## Store listing tab

| Field                  | Value                                                                                                                                 |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Name                   | Pebble (from the manifest)                                                                                                            |
| Summary                | Spelling and grammar help while you type on any site, plus AI rewrites on a held key. (from the manifest, 132 characters at most: 85) |
| Category               | Productivity › Tools                                                                                                                  |
| Language               | English                                                                                                                               |
| Store icon             | `icon-128.png` (the same file as `public/icon/128.png`: 96 px artwork inside 16 px of transparent padding)                            |
| Screenshots            | `screenshot-1.png` … `screenshot-5.png`, 1280×800, in that order (see below)                                                          |
| Small promo tile       | `promo-small-440x280.png`                                                                                                             |
| Marquee promo tile     | `promo-marquee-1400x560.png` (only used if the store features Pebble)                                                                 |
| Homepage / support URL | Optional. The GitHub repo works for both.                                                                                             |

### Screenshots

| File               | Caption                                                                                                                                         |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `screenshot-1.png` | Fix a word without leaving the keyboard. Suggestions appear under the word you’re typing. Tab picks one, Enter puts it in.                      |
| `screenshot-2.png` | Catch the slips you missed. Misspellings and grammar slips are underlined. Checked on your computer; nothing is sent.                           |
| `screenshot-3.png` | Spell it the way it sounds. Corrections come from a word list on your computer, so they’re instant and work offline.                            |
| `screenshot-4.png` | Hold Alt and pick a version. A short hold sends your text to your own ChatGPT or OpenRouter account. The words each version changed are marked. |
| `screenshot-5.png` | Or say what you want. Tap Alt and type an instruction: shorter, friendlier, more formal.                                                        |

Screenshot 4 uses a second Style, "A few ways", that asks for three versions; the default Style usually returns one.

### Description

```
Pebble fixes your writing in the box you're already typing in: emails, chats, comments, docs and forms on any site.

SPELLING AS YOU TYPE
Suggestions appear under the word you're typing. Press Tab to pick one, then Enter to put it in, a number to choose another, or Space to take it and keep typing. Pebble understands words spelled the way they sound, so "fizics" finds "physics" and "nolij" finds "knowledge". It also offers to finish the word you're typing. Press Esc twice to teach it a word it doesn't know.

UNDERLINES FOR WHAT YOU MISSED
Misspelled words get a line under them, and so do grammar slips in English, like "their is" or "he go". Point at one, or move the caret into it, and the fixes open right there. In settings you can pick a solid, wavy or dotted line or a tint, choose American, British, Australian, Canadian or Indian English, or turn grammar off.

ALL ON YOUR COMPUTER
Spelling comes from a word list inside the extension, and grammar from Harper, a checker that runs inside Pebble. Both are instant, work offline, and what you type for them never leaves your device.

AI REWRITES WHEN YOU ASK
Hold Alt (Option on a Mac) in a text box and Pebble rewrites what you've written: fixed spelling, grammar and punctuation, in your own voice. When there's more than one good way to say it, you get up to three versions, with the words each one changed marked. Press a number to use one.
Tap Alt instead to say what you want first: shorter, friendlier, more formal, or "write a thank-you note" in an empty box.
Styles tell Pebble how you like to write, like casual or formal. Switch between them with Tab while you type an instruction.
Rewrites use your own account: sign in with ChatGPT, or paste an OpenRouter key and pick a model. Nothing is sent until you hold or tap the key.

MADE FOR THE KEYBOARD
Every action has a key, and you can change the main ones, including the key you hold for rewrites. To turn Pebble off for a site, use its button in the toolbar.

QUIET BY DESIGN
Pebble shows a small bar at your cursor and underlines in the box you're typing in, and gets out of the way when you don't need them. No sidebars or panels. Now and then it shows a short tip about a feature that would help on the site you're on: never in your first day, and at most one every three days. You can turn tips off in settings.

FREE, WITH AN OPTIONAL PRO
Everything above is free, with 2 Styles and 3 Snippets (type ;name for an address, a sign-off or a link you use a lot).
Pebble Pro is one payment of $4.99, not a subscription. It adds:
- a Style for each site, like casual for chat and polished for email
- unlimited Styles
- spelling help in 18 more languages, like Spanish, French and German
- unlimited Snippets
- sync of your words, Styles and Snippets to every Chrome you sign in to, through your Google account
You pay on Polar's checkout page and get a license key by email. Paste it into Pebble to turn Pro on.
```

**[Polar]** in the block above: the last line ("You pay on Polar's checkout page…").

## Privacy practices tab

**Single purpose**

```
Pebble helps people write in text fields on websites: it suggests spelling corrections and underlines spelling and grammar mistakes while they type and, when they ask, rewrites their text with an AI model from their own account.
```

**Permission justifications**

| Permission                                           | Justification                                                                                                                                                                                                                                                                                                                                                       |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `storage`                                            | Saves the user's settings, personal word list, Styles, Snippets, recent instructions, AI sign-in and Pro license on their device. With Pro sync turned on, it also uses Chrome's sync storage, so Chrome carries their words, Styles, Snippets and settings to their other browsers signed in to the same Google account.                                           |
| `tabs`                                               | Opens the welcome page after install, Pebble's settings pages and the ChatGPT sign-in page; notices when sign-in finishes in that tab and closes it; reads the current tab's address so the toolbar popup can turn Pebble off for that site or explain why Pebble can't run there; and reloads a tab that was open before Pebble was installed, when the user asks. |
| Host permission (content script on all sites)        | Spelling suggestions, underlines and rewrites work in any text field the user types in, so the script that shows them runs on every site, including frames inside a page. It reads the field being typed in, and the page's title and site name to send with a rewrite the user asks for.                                                                           |
| `https://chatgpt.com/*`, `https://auth.openai.com/*` | Signing in with the user's ChatGPT account, listing the models it offers, and sending their text to it when they ask for a rewrite.                                                                                                                                                                                                                                 |
| `https://openrouter.ai/*`                            | Listing OpenRouter models and sending the user's text to the model they chose, when they ask for a rewrite.                                                                                                                                                                                                                                                         |
| `https://api.polar.sh/*` **[Polar]**                 | Only if the license check needs it: checking a Pebble Pro license key the user pasted in with Polar, the store that sold it. Only the key is sent.                                                                                                                                                                                                                  |

Two downloads need no host permission (both are public files any page can fetch), but the privacy policy names them: language word lists from `cdn.jsdelivr.net`, and the latest Codex version number from `registry.npmjs.org`, which ChatGPT's model list needs.

**Remote code:** No, I am not using remote code. (All code is in the package, including the grammar checker's WebAssembly, which the `wasm-unsafe-eval` in the manifest's content security policy lets the package run. Language packs downloaded later are word lists, not code. The AI providers return text only.)

**Data usage** (tick these and nothing else)

- **Personally identifiable information:** the email address of the ChatGPT account, read from the sign-in token, shown on the settings page and stored on the device. **[Polar]** If the license check keeps the buyer's email from Polar's answer (the Pro page shows "Paid with" today), add it here.
- **Authentication information:** the ChatGPT sign-in tokens or the OpenRouter key, stored on the device and sent only to that provider. **[Polar]** The Pebble Pro license key, stored on the device and sent only to Polar to check it.
- **Personal communications:** the text being rewritten can be an email or a chat message, and it is sent to the user's chosen AI provider when they ask.
- **Website content:** the text in the field (or the selection), the page's title and the site name are sent to the user's chosen AI provider when they hold or tap the rewrite key. Spelling and grammar never send anything.

Not ticked: **Financial and payment information.** **[Polar]** The buyer pays on Polar's own checkout page; Pebble never sees their card or payment details.

Pro sync isn't collection by the developer: Chrome keeps the synced settings in the user's own Google account, and only when they turn sync on. The privacy policy still says so.

Then tick all three certifications: no selling or transferring data to third parties outside the approved uses, no use or transfer for purposes unrelated to the single purpose, and no use or transfer to determine creditworthiness or for lending.

**Privacy policy URL:** required because Pebble handles the data above. Host the text below anywhere public (a GitHub Pages page, a gist or a repo file) and paste its URL.

## Privacy policy (draft to host)

```
Pebble privacy policy

Pebble is a browser extension that helps you write in text fields. This policy covers what it does with your data.

What stays on your device
Spelling suggestions and underlines come from a word list inside the extension. Grammar is checked by Harper, a checker that runs inside Pebble on your computer. The words you type for spelling and grammar are never sent anywhere.
Your settings, personal word list, Styles, Snippets, recent instructions, AI sign-in (ChatGPT tokens and email address, or your OpenRouter key) and Pebble Pro license key are kept in your browser's extension storage on your device. To time its occasional tips, Pebble also keeps a few counts on your device, such as how often you used rewrites on a site. These are counts and site names, never the text you typed.

What is sent, and only when you ask
When you hold or tap the rewrite key, Pebble sends the text in the field you're typing in (or just your selection), any instruction you typed, and the page's title and site name (for context) to the AI provider you chose: OpenAI (when you sign in with ChatGPT) or OpenRouter. They return rewrites, which Pebble shows you. Their own privacy policies cover what they do with it.
When you add a spelling language (Pebble Pro), Pebble downloads that language's word list from jsDelivr (cdn.jsdelivr.net), a public file server. Nothing you typed is sent.
When Pebble lists the models your ChatGPT account offers, it first looks up the latest version number of OpenAI's Codex app on the npm registry (registry.npmjs.org), because ChatGPT lists models by app version. Nothing about you is sent.

Sync (Pebble Pro, only if you turn it on)
Your words, Styles, Snippets and settings are stored with Chrome's own sync, in your Google account, so they're the same on every Chrome you sign in to. Google's privacy policy covers that storage. You can turn sync off on Pebble's Backup & sync page.

Paying for Pebble Pro
Pebble Pro is sold by Polar (polar.sh), which handles the payment as the merchant of record. Polar sees your email address and payment details; Pebble never does. Polar emails you a license key. When you paste it into Pebble, Pebble sends the key to Polar to check that it's valid. Polar's privacy policy covers what it keeps.

What the developer receives
Nothing. Pebble has no server, no analytics and no tracking. It doesn't sell, share or transfer your data to anyone.

Removing your data
Sign out or clear your OpenRouter key on Pebble's settings page, or remove the extension to delete everything it stored on your device. If you used sync, the synced copy stays in your Chrome sync data until you clear that data in your Google Account.

Contact
<your contact email or the repo's issues page>
```

**[Polar]** in the block above: the "Pebble Pro license key" in the stored list, and all of "Paying for Pebble Pro".
