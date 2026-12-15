# Chrome Web Store listing

Everything the developer dashboard asks for, in the order its tabs ask. Images
are in this folder; rebuild them with `pnpm build && node store/capture.mjs`
(screenshot 4 makes a real AI request with your `~/.codex/auth.json`).

## Package

- Upload the zip from `pnpm zip` (`.output/pebble-<version>-chrome.zip`).
- The version comes from `package.json`: `1.0.0` was the first upload, `1.1.0` the renamed listing. Every later upload needs a higher number.
- **Before the first upload, set up Pebble Pro in Polar** (polar.sh):
  1. Create the product: Pebble Pro, $4.99, one-time.
  2. Give it a **License key** benefit. An activation limit (say 3) caps how many browsers one key unlocks; Pebble handles keys with or without one.
  3. Make a checkout link for it.
  4. Copy `.env.example` to `.env` and fill in the organization id, the checkout link and the customer portal link. `pnpm zip` reads `.env`; a build without them still works, but its Pro buttons say Pro isn't set up.
  5. To try it first, point `WXT_POLAR_API` at `https://sandbox-api.polar.sh` with a sandbox organization, and buy with Stripe's test card.

## Store listing tab

| Field                  | Value                                                                                                                                                                             |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Name                   | Pebble: Spell Checker, Grammar Check & AI Rewrite (from the manifest, 75 characters at most: 49)                                                                                  |
| Summary                | Free spell checker and grammar checker for any text box. Fixes typos as you type, offline and private. Hold Alt for AI rewrites. (from the manifest, 132 characters at most: 128) |
| Category               | Productivity › Tools                                                                                                                                                              |
| Language               | English                                                                                                                                                                           |
| Store icon             | `icon-128.png` (the same file as `packages/app/public/icon/128.png`: 96 px artwork inside 16 px of transparent padding)                                                           |
| Screenshots            | `screenshot-1.png` … `screenshot-5.png`, 1280×800, in that order (see below)                                                                                                      |
| Small promo tile       | `promo-small-440x280.png`                                                                                                                                                         |
| Marquee promo tile     | `promo-marquee-1400x560.png` (only used if the store features Pebble)                                                                                                             |
| Homepage / support URL | Optional. The GitHub repo works for both.                                                                                                                                         |

### Screenshots

| File               | Caption                                                                                                                                         |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `screenshot-1.png` | Fix a word without leaving the keyboard. Suggestions appear under the word you’re typing. Tab picks one, Enter puts it in.                      |
| `screenshot-2.png` | Catch the slips you missed. Misspellings and grammar slips are underlined. Checked on your computer; nothing is sent.                           |
| `screenshot-3.png` | Finish long words as you type. Start a word and Pebble offers the rest. Instant and offline: spelling is checked on your computer.              |
| `screenshot-4.png` | Hold Alt and pick a version. A short hold sends your text to your own ChatGPT or OpenRouter account. The words each version changed are marked. |
| `screenshot-5.png` | Or say what you want. Tap Alt and type an instruction: shorter, friendlier, more formal.                                                        |

Screenshot 4 uses a second Style, "A few ways", that asks for three versions; the default Style usually returns one.

### Description

Name no other products as places Pebble works (Gmail, Slack, …): the store rejected 1.1.0 for keyword spam over such a list. Naming ChatGPT and OpenRouter as the accounts rewrites use is a feature, not a list, and stays.

```
Pebble is a free spell checker and grammar checker for the box you're already typing in: email, documents, chat, and comments and forms on any site. It fixes typos as you type, underlines grammar mistakes, and rewrites your text with AI when you ask. No sidebars, no account to make, and spelling and grammar never leave your computer.

SPELL CHECK AS YOU TYPE
Suggestions appear under the word you're typing. Press Tab to pick one, then Enter to put it in, a number to choose another, or Space to take it and keep typing. It also offers to finish long words. Press Esc twice to teach it a word it doesn't know.

GRAMMAR CHECK AND PROOFREADING
Misspelled words get a line under them, and so do grammar mistakes in English, like "their is" or "he go". Point at one, or move the caret into it, and the fixes open right there. In settings you can pick a solid, wavy or dotted line or a tint, choose American, British, Australian, Canadian or Indian English, or turn grammar off.

ALL ON YOUR COMPUTER
Spelling comes from a word list inside the extension, and grammar from Harper, a checker that runs inside Pebble. Both are instant, work offline, and what you type for them never leaves your device.

AI REWRITES WHEN YOU ASK
Hold Alt (Option on a Mac) in a text box and Pebble rewrites what you've written: fixed spelling, grammar and punctuation, in your own voice. When there's more than one good way to say it, you get up to three versions, with the words each one changed marked. Press a number to use one.
Tap Alt instead to say what you want first: rephrase it, make it shorter, friendlier or more formal, or "write a thank-you note" in an empty box.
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
- sync of your words, Styles and Snippets across Chrome, Firefox and the Pebble desktop app, encrypted on your device
You pay on Polar's checkout page and get a license key by email. Paste it into Pebble to turn Pro on.
```

## Privacy practices tab

**Single purpose**

```
Pebble helps people write in text fields on websites: it suggests spelling corrections and underlines spelling and grammar mistakes while they type and, when they ask, rewrites their text with an AI model from their own account.
```

**Permission justifications**

| Permission                                           | Justification                                                                                                                                                                                                                                                                                                                                                       |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `storage`                                            | Saves the user's settings, personal word list, Styles, Snippets, recent instructions, AI sign-in and Pro license on their device. With Pro sync turned on, it also keeps a note of what was last synced, so only what changed is sent.                                                                                                                              |
| `tabs`                                               | Opens the welcome page after install, Pebble's settings pages and the ChatGPT sign-in page; notices when sign-in finishes in that tab and closes it; reads the current tab's address so the toolbar popup can turn Pebble off for that site or explain why Pebble can't run there; and reloads a tab that was open before Pebble was installed, when the user asks. |
| `alarms`                                             | With Pro sync turned on, wakes Pebble every 5 minutes to sync the user's words, Styles, Snippets and settings (encrypted on the device first) with their other browsers and the Pebble desktop app. With sync off, it does nothing.                                                                                                                                 |
| Host permission (content script on all sites)        | Spelling suggestions, underlines and rewrites work in any text field the user types in, so the script that shows them runs on every site, including frames inside a page. It reads the field being typed in, and the page's title and site name to send with a rewrite the user asks for.                                                                           |
| `https://chatgpt.com/*`, `https://auth.openai.com/*` | Signing in with the user's ChatGPT account, listing the models it offers, and sending their text to it when they ask for a rewrite.                                                                                                                                                                                                                                 |
| `https://openrouter.ai/*`                            | Listing OpenRouter models and sending the user's text to the model they chose, when they ask for a rewrite.                                                                                                                                                                                                                                                         |

Three services need no host permission (each allows requests from any site), but the privacy policy names them: language word lists from `cdn.jsdelivr.net`, the latest Codex version number from `registry.npmjs.org`, which ChatGPT's model list needs, and Polar's license check at `api.polar.sh`, for Pebble Pro.

**Remote code:** No, I am not using remote code. (All code is in the package, including the grammar checker's WebAssembly, which the `wasm-unsafe-eval` in the manifest's content security policy lets the package run. Language packs downloaded later are word lists, not code. The AI providers return text only.)

**Data usage** (tick these and nothing else)

- **Personally identifiable information:** the email address of the ChatGPT account, read from the sign-in token, shown on the settings page and stored on the device.
- **Authentication information:** the ChatGPT sign-in tokens or the OpenRouter key, stored on the device and sent only to that provider. The Pebble Pro license key, stored on the device and sent only to Polar to check it.
- **Personal communications:** the text being rewritten can be an email or a chat message, and it is sent to the user's chosen AI provider when they ask.
- **Website content:** the text in the field (or the selection), the page's title and the site name are sent to the user's chosen AI provider when they hold or tap the rewrite key. Spelling and grammar never send anything.

Not ticked: **Financial and payment information.** The buyer pays on Polar's own checkout page; Pebble never sees their card or payment details.

Pro sync, only when the user turns it on: their words, Styles, Snippets and settings are encrypted on the device with a key derived from their Pro license key, then stored on Pebble's sync server (`sync.cabbry.com`, a Cloudflare Worker). The developer holds only the encrypted copy and can't read it; the user can delete it from Settings → Backup & sync. The privacy policy says so.

Then tick all three certifications: no selling or transferring data to third parties outside the approved uses, no use or transfer for purposes unrelated to the single purpose, and no use or transfer to determine creditworthiness or for lending.

**Privacy policy URL:** required because Pebble handles the data above. Host the text below anywhere public (a GitHub Pages page, a gist or a repo file) and paste its URL.

## Privacy policy (draft to host)

```
Pebble privacy policy

Pebble is a browser extension, and a desktop app for Windows, macOS and Linux, that helps you write in text fields. This policy covers what both do with your data.

What stays on your device
Spelling suggestions and underlines come from a word list inside the extension. Grammar is checked by Harper, a checker that runs inside Pebble on your computer. The words you type for spelling and grammar are never sent anywhere.
Your settings, personal word list, Styles, Snippets, recent instructions, AI sign-in (ChatGPT tokens and email address, or your OpenRouter key) and Pebble Pro license key are kept in your browser's extension storage on your device. To time its occasional tips, Pebble also keeps a few counts on your device, such as how often you used rewrites on a site. These are counts and site names, never the text you typed.
The desktop app reads the text field you're typing in through your computer's accessibility features, to check spelling and grammar on your computer. It keeps the same things in a settings file on your computer instead of browser storage.

What is sent, and only when you ask
When you hold or tap the rewrite key, Pebble sends the text in the field you're typing in (or just your selection), any instruction you typed, and the page's title and site name (in the desktop app, the window's title and the app's name) for context, to the AI provider you chose: OpenAI (when you sign in with ChatGPT) or OpenRouter. They return rewrites, which Pebble shows you. Their own privacy policies cover what they do with it.
When you add a spelling language (Pebble Pro), Pebble downloads that language's word list from jsDelivr (cdn.jsdelivr.net), a public file server. Nothing you typed is sent.
When Pebble lists the models your ChatGPT account offers, it first looks up the latest version number of OpenAI's Codex app on the npm registry (registry.npmjs.org), because ChatGPT lists models by app version. Nothing about you is sent.

Sync (Pebble Pro, only if you turn it on)
Sync keeps your words, Styles, Snippets and settings the same in Chrome, Firefox and the desktop app wherever your Pro key is in use. Pebble encrypts them on your device, with a key made from your Pro license key, and sends the encrypted copy to Pebble's sync server (sync.cabbry.com). The server can't read it: it stores the encrypted copy, a number made from your license key that names it, and when it last changed. It doesn't receive your license key, email address or anything you typed in a text field. The server runs on Cloudflare, whose privacy policy covers the connection itself (such as your IP address). In Firefox, Pebble asks your permission before it first sends anything.
You can turn sync off, or delete the synced copy from the server, on Pebble's Backup & sync page.

Updates (desktop app)
The desktop app checks for a new version at start and every 6 hours by downloading a small file from GitHub (github.com), where its updates are published; GitHub's privacy statement covers that request. Versions 0.1.0 and 0.1.1 check downloads.cabbry.com, a file server run by the developer, instead. Nothing about you or what you type is sent, beyond what any download sends (your IP address and the app's version).

Paying for Pebble Pro
Pebble Pro is sold by Polar (polar.sh), which handles the payment as the merchant of record. Polar sees your email address and payment details; Pebble never sees your card. Polar emails you a license key. When you paste it into Pebble, Pebble sends the key to Polar with a name for this install (such as "Pebble in Chrome on Windows", or "Pebble for Mac" in the desktop app), so you can see in Polar where the key is used. After that, Pebble checks the key with Polar about once a day, so a refunded key stops working. Removing the key on Pebble's Pro page frees this install's place on it. Polar's privacy policy covers what it keeps.

What the developer receives
Pebble has no analytics and no tracking, and it doesn't sell, share or transfer your data to anyone. Its only servers are the sync server, which holds encrypted copies it can't read, and downloads.cabbry.com, which serves updates to versions 0.1.0 and 0.1.1 of the desktop app. If you buy Pebble Pro, Polar shows the developer your email address and purchase, as any store shows a seller their orders.

Removing your data
Sign out or clear your OpenRouter key on Pebble's settings page, or remove the extension to delete everything it stored on your device. For the desktop app, uninstall it and delete its settings folder (%APPDATA%\com.cabbry.pebble on Windows, ~/Library/Application Support/com.cabbry.pebble on a Mac). If you used sync, delete the synced copy on Pebble's Backup & sync page before you remove Pebble.

Contact
<your contact email or the repo's issues page>
```
