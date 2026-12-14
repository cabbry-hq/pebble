// Everyday words the word lists' sources lack: the subtitles are from 2018
// and older, the dictionary older still. Written for Pebble, not taken from
// either source. build-words.mjs merges them in. A plural needs its own entry:
// the engine takes plurals only of common words ("apps") and personal ones.

/** Correct words to offer as well as accept, like the dictionary's rarer words (known.txt). */
export const EVERYDAY = `
app apps emoji emojis wifi covid meme memes selfie selfies gif gifs signup signups
checkbox checkboxes dropdown dropdowns onboarding timezone timezones login logins
logout username usernames hashtag hashtags podcast podcasts smartphone smartphones
blog blogs vlog vlogs livestream livestreams screenshot screenshots webinar webinars
chatbot chatbots inbox inboxes popup popups tooltip tooltips dashboard dashboards
workflow workflows website websites email emails emailed emailing online offline
laptop laptops bluetooth touchscreen touchscreens ebook ebooks unfollow unfollowed
retweet retweets retweeted unmute unmuted googled googling texting texted startup
startups smartwatch smartwatches earbud earbuds homepage homepages crypto
cryptocurrency cryptocurrencies blockchain blockchains pdf pdfs url urls
`;

/**
 * Correct words to accept but never offer (seen.txt): chat shorthand, and
 * names written lowercase or starting a sentence ("Instagram is down").
 */
export const ACCEPTED = `
lol lmao omg btw thx pls plz imo imho fyi tbh idk brb ttyl np jk dm dms irl afaik iirc smh
instagram bitcoin whatsapp iphone ipad tiktok linkedin netflix spotify gmail youtube reddit
github paypal venmo airbnb wikipedia skype chatgpt openai macbook ethereum dropbox pinterest
snapchat
`;

const words = (list) => list.split(/\s+/).filter(Boolean);

/** Adds the lists above to a build's sets, leaving words they already hold where they are. */
export function addExtras({ ranked, known, seen }) {
  for (const word of words(EVERYDAY)) {
    if (!ranked.has(word)) known.add(word);
  }
  for (const word of words(ACCEPTED)) {
    if (!ranked.has(word) && !known.has(word)) seen.add(word);
  }
}
