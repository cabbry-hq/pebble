// One-line boxes that hold no writing: searches, addresses, names, numbers,
// codes and secrets, where spelling help only gets in the way. The same words
// as the desktop app's stay_out.rs, so both stay out of the same boxes.

/** A box's whole label when it names a mail's recipients ("To", "Cc"). */
const RECIPIENTS = new Set(["to", "cc", "bcc", "from"]);

/** Words in a label that say the box holds no writing. */
const WORDS = new Set([
  "search",
  "find",
  "filter",
  "url",
  "email",
  "username",
  "login",
  "password",
  "passcode",
  "pin",
  "otp",
  "code",
  "phone",
  "mobile",
  "tel",
  "zip",
  "postcode",
  "address",
  "account",
  "card",
  "cvv",
  "cvc",
  "iban",
  "ssn",
  "captcha",
  "token",
  "secret",
  "key",
  "name",
  "firstname",
  "lastname",
  "surname",
  "filename",
  "date",
  "birthday",
  "dob",
  "age",
  "number",
  "amount",
  "price",
  "quantity",
  "city",
  "country",
]);

/** Two-word labels that mean the same (after "e-mail" or "logIn" is split into words). */
const PAIRS = ["e mail", "log in", "sign in", "sign up", "user id"];

const EMAIL = /^[^@\s]+@[^@\s.]+(\.[^@\s.]+)+$/;

/**
 * A label's words in lower case, split at anything not a letter or digit and
 * where camelCase turns ("searchField" → "search", "field").
 */
export function labelWords(label: string): string[] {
  return label
    .replace(/(\p{Ll}|\d)(\p{Lu})/gu, "$1 $2")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/**
 * Why Pebble stays out of a one-line box whose labels (its label, placeholder,
 * title, name, id, autocomplete) are `labels`, if it does: the word that gave it away.
 */
export function noWritingIn(labels: Iterable<string>): string | null {
  for (const label of labels) {
    if (label.includes("@") && label.split(/\s+/).some((token) => EMAIL.test(token))) return "an email address";
    const words = labelWords(label);
    if (words.length === 1 && RECIPIENTS.has(words[0])) return words[0];
    const word = words.find((w) => WORDS.has(w));
    if (word) return word;
    for (let i = 0; i + 1 < words.length; i++) {
      const pair = `${words[i]} ${words[i + 1]}`;
      if (PAIRS.includes(pair)) return pair;
    }
  }
  return null;
}
