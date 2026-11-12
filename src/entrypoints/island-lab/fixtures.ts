import { IconBookmark, IconLanguage, IconPalette, IconSlash } from "@tabler/icons-react";
import type { IslandState } from "@/components/island/state";
import type { Tip } from "@/components/island/tips";
import { siteOf, sitePitch } from "@/lib/site-kinds";
import type { Candidate } from "@/lib/words/engine";

/**
 * Island states for the lab, entering through the same boundary the real
 * controller uses (IslandState). Demo is what the Island usually shows; Worst
 * is the realistic worst for every value it renders, within the limits the
 * code enforces: 6 Candidates (engine.ts), 3 Rewrites (rewrite.ts), 8,000
 * characters of target text (messages.ts), 120-character model errors.
 */

export type Dataset = "demo" | "worst" | "empty" | "one";
export type ViewName =
  | "candidates"
  | "picking"
  | "learn"
  | "charge"
  | "composer"
  | "writing"
  | "rewrites"
  | "connect"
  | "message"
  | "snippets"
  | "tip-site"
  | "tip-language"
  | "tip-style"
  | "tip-snippet"
  | "upgrade";

export const VIEWS: ViewName[] = [
  "candidates",
  "picking",
  "learn",
  "charge",
  "composer",
  "writing",
  "rewrites",
  "connect",
  "message",
  "snippets",
  "tip-site",
  "tip-language",
  "tip-style",
  "tip-snippet",
  "upgrade",
];

/** Views that show a Tip or the upgrade sheet on the page, not the Island. */
export const TIP_VIEWS: ViewName[] = ["tip-site", "tip-language", "tip-style", "tip-snippet", "upgrade"];
export const DATASETS: Dataset[] = ["demo", "worst", "empty", "one"];

const word = (w: string) => ({ word: w, start: 0, end: w.length });
const fix = (w: string): Candidate => ({ word: w, kind: "correction" });
const more = (w: string): Candidate => ({ word: w, kind: "completion" });

/** A long email, the kind of text people really select and Charge. */
const LONG_ORIGINAL = `hi team,

just following up on yesterdays meeting about the q3 launch. i think we agreed that the landing page copy needs another pass before legal reviews it, and that the pricing table should show annual and monthly side by side instead of the toggle we have now. bartholomew mentioned the onboarding emails are still using the old product name in three places, can someone own that? also the press kit link in the footer goes to a 404, the right one is https://example.com/workspaces/acme/projects/q3-launch/docs/9f8e7d6c5b4a?tab=comments&filter=unresolved

on timing, if we want to hit the 14th we need final copy by friday. i know thats tight. if its not realistic please say so now rather then on thursday night.

thanks, aleksandra`;

const LONG_REWRITE = `Hi team,

Following up on yesterday's meeting about the Q3 launch. We agreed that the landing page copy needs another pass before Legal reviews it, and that the pricing table should show annual and monthly prices side by side instead of the current toggle. Bartholomew mentioned that the onboarding emails still use the old product name in three places. Could someone take that on? Also, the press kit link in the footer leads to a 404; the correct one is https://example.com/workspaces/acme/projects/q3-launch/docs/9f8e7d6c5b4a?tab=comments&filter=unresolved

On timing: to hit the 14th, we need final copy by Friday. I know that's tight. If it isn't realistic, please say so now rather than on Thursday night.

Thanks,
Aleksandra`;

/** The writer also writes Bengali (a real Rewrite from the screenshot that started this). */
const BENGALI = "বিনম্র শ্রদ্ধা ও কৃতজ্ঞতার সঙ্গে জানাচ্ছি যে আগামী শুক্রবারের মধ্যে চূড়ান্ত খসড়াটি পাঠিয়ে দেওয়া হবে।";

/** One unbreakable token: a pasted link with no spaces. */
const URL_ONLY =
  "See https://example.com/workspaces/acme/projects/q3-launch/docs/9f8e7d6c5b4a?tab=comments&filter=unresolved 👩🏽‍💻";

const ARABIC = "شكراً لك على رسالتك، سأرد عليك قبل نهاية الأسبوع إن شاء الله.";

/** friendlyError keeps the provider's first line, cut at 120 characters. */
const PROVIDER_ERROR =
  "Invalid 'input[0].content[0].text': string too long. Expected a string with maximum length 1048576, but got a str…";

const snip = (trigger: string, text: string): Candidate => ({ word: text, kind: "snippet", trigger });

/**
 * Tips, built the way `consider` in tips.tsx builds them. Worst is the
 * longest site and language names Pebble knows, a pasted email (snippets
 * find emails), and an instruction that ends in a link, cut at 90 characters.
 */
export function tipFixture(view: ViewName, data: Dataset): Tip {
  const site = (host: string, otherHost?: string): Tip => {
    const here = siteOf(host)!;
    const pitch = sitePitch(here, otherHost ? siteOf(otherHost) : null);
    return {
      id: "site-style",
      icon: IconPalette,
      ...pitch,
      pitch,
      action: "Pick a Style",
      then: "Pick a Style",
      pro: true,
      feature: "site-styles",
      path: "/styles",
    };
  };
  switch (view) {
    case "tip-site":
    case "upgrade":
      return {
        demo: site("app.slack.com", "mail.google.com"),
        worst: site("mail.proton.me", "chat.google.com"),
        empty: site("acme.zendesk.com"),
        one: site("x.com", "mail.google.com"),
      }[data];
    case "tip-language": {
      const name = { demo: "Spanish", worst: "Portuguese (Portugal)", empty: "Dutch", one: "Thai" }[data];
      return {
        id: "language",
        icon: IconLanguage,
        title: `Writing in ${name}?`,
        body: `Pebble checks spelling in English. Add ${name} and it suggests ${name} words as well.`,
        action: `Add ${name}`,
        then: `Add ${name}`,
        pro: true,
        feature: "languages",
        path: "/languages",
      };
    }
    case "tip-style": {
      const quote = {
        demo: "shorter, and lead with the ask",
        worst: "rewrite it in the voice from https://example.com/workspaces/acme/brand/voice-guidelines-2025-final-v3",
        empty: "make it sound less passive-aggressive but keep the bit about the deadline being non-negotiable please",
        one: "خليها أقصر وألطف",
      }[data];
      return {
        id: "instruction-style",
        icon: IconBookmark,
        title: "Keep this as a Style",
        quote,
        body: "You’ve asked for this a few times. As a Style it’s one Tab away in the Composer.",
        action: data === "demo" ? "Save as a Style" : "Unlock and save",
        then: "Save as a Style",
        pro: data !== "demo",
        feature: "styles",
        path: "/styles",
      };
    }
    default: {
      const quote = {
        demo: "Best regards from the whole team at Northwind Studio",
        worst: "bartholomew.fitzgerald@northwind-industries-holdings.example.com",
        empty: "aleksandrawisniewskakowalczyk@northwindindustriesholdings.com",
        one: "jo@x.io",
      }[data];
      return {
        id: "snippet",
        icon: IconSlash,
        title: "Save repeated text",
        quote,
        body: "You’ve typed this a few times. Save it as a Snippet, then type ;name to bring it back.",
        action: data === "demo" ? "Save as a Snippet" : "Unlock and save",
        then: "Save as a Snippet",
        pro: data !== "demo",
        feature: "snippets",
        path: "/snippets",
      };
    }
  }
}

export function fixture(view: ViewName, data: Dataset): IslandState {
  switch (view) {
    case "snippets": {
      // TRIGGER allows 24 letters or digits; text up to 10,000 characters.
      const sets: Record<Dataset, { typed: string; list: Candidate[] }> = {
        demo: { typed: ";a", list: [snip("addr", "14 Garden Row, Leeds LS6 2AB")] },
        worst: {
          typed: ";s",
          list: [
            snip("signatureforclientteam", "Thanks,\nAleksandra Wiśniewska-Kowalczyk\nHead of Partnerships, Northwind"),
            snip("s", "bartholomew.fitzgerald@northwind-industries-holdings.example.com"),
            snip("sched", "https://calendly.com/northwind-industries-holdings/30min-intro-call"),
            snip("sig2", "مع خالص التحيات، فريق الدعم"),
            snip("smile", "🙂👍🏽"),
            snip("sv", "Vielen Dank für Ihre Geduld. Wir melden uns innerhalb von 24 Stunden."),
          ],
        },
        empty: { typed: ";zz", list: [] },
        one: { typed: ";j", list: [snip("j", "J")] },
      };
      const { typed, list } = sets[data];
      return { kind: "candidates", word: word(typed), candidates: list, highlight: -1, picking: false };
    }
    case "candidates":
    case "picking": {
      const picking = view === "picking";
      const sets: Record<Dataset, { typed: string; list: Candidate[] }> = {
        demo: { typed: "becuase", list: [fix("because"), fix("became"), fix("recuse")] },
        // MAX_CANDIDATES is 6, and dictionary words this long are real.
        worst: {
          typed: "internationalisaton",
          list: [
            fix("internationalisation"),
            fix("internationalization"),
            fix("internationalisations"),
            more("internationalist"),
            more("internationalists"),
            more("internationally"),
          ],
        },
        empty: { typed: "becuase", list: [] },
        one: { typed: "teh", list: [fix("the")] },
      };
      const { typed, list } = sets[data];
      return {
        kind: "candidates",
        word: word(typed),
        candidates: list,
        // Worst case picks the last one: the far right edge.
        highlight: picking ? Math.max(0, list.length - 1) : -1,
        picking,
      };
    }
    case "learn": {
      const w = { demo: "Wxt", worst: "Donaudampfschifffahrtsgesellschaftskapitän", empty: "", one: "J" }[data];
      return { kind: "learn", word: w, learned: false };
    }
    case "charge":
      return { kind: "charging", ms: 1200 };
    case "composer":
      return {
        kind: "composer",
        draft:
          data === "worst"
            ? "Make it shorter and friendlier, keep the link and the date exactly as they are, don't add any greeting I didn't write, and use British spelling throughout because the client is in Manchester and noticed last time"
            : "",
        refining: data === "worst" || data === "one" ? [LONG_REWRITE] : null,
        writing: false,
      };
    case "writing":
    case "rewrites": {
      const sets: Record<Dataset, { original: string; rewrites: string[] }> = {
        demo: {
          original: "i has a apple and it are red",
          rewrites: ["I have an apple, and it is red.", "I've got an apple, and it's red.", "I have a red apple."],
        },
        worst: { original: LONG_ORIGINAL, rewrites: [LONG_REWRITE, BENGALI, URL_ONLY] },
        empty: { original: "i has a apple", rewrites: [] },
        one: { original: "thx", rewrites: [ARABIC] },
      };
      const { original, rewrites } = sets[data];
      if (view === "writing") {
        // Mid-stream: the last Rewrite is half written.
        const partial = rewrites.map((r, i) => (i === rewrites.length - 1 ? r.slice(0, Math.ceil(r.length / 2)) : r));
        return { kind: "generating", original, rewrites: partial };
      }
      return { kind: "rewrites", original, rewrites, highlight: rewrites.length ? 0 : -1 };
    }
    case "connect":
      return {
        kind: "connect",
        reason: {
          demo: "Sign in with ChatGPT",
          worst: "The model refused the key or sign-in.",
          empty: "",
          one: "Add an OpenRouter key",
        }[data],
      };
    case "message": {
      const m: Record<Dataset, { text: string; tone: "error" | "info" }> = {
        demo: { text: "Copied to the clipboard", tone: "info" },
        worst: { text: PROVIDER_ERROR, tone: "error" },
        empty: { text: "", tone: "info" },
        one: { text: "Off on docs.internal.northwind-industries-holdings.example.com", tone: "info" },
      };
      return { kind: "message", ...m[data] };
    }
    default:
      return { kind: "hidden" };
  }
}

type StyleChoice = { id: string; name: string };
const style = (id: string, name: string): StyleChoice => ({ id, name });

/**
 * The Composer's Styles, as stored; the lab passes them through use-island's
 * styleChoice like the real controller. The Styles page caps a name at 32 characters; a
 * backup or another device's sync accepts 64 (backup.ts) and up to 200 Styles.
 */
export function styleFixture(data: Dataset): { styles: StyleChoice[]; styleId: string | undefined } {
  switch (data) {
    case "demo":
      return { styles: [style("default", "Default"), style("pro", "Professional")], styleId: "pro" };
    case "worst": {
      const styles = [
        style("default", "Default"),
        // The Styles page's longest, selected: the chip's widest.
        style("board", "For the board: formal, no jargon"),
        // Arrived by sync, at backup.ts's 64.
        style("synced", "Formal English for the Manchester client, British spelling"),
        style("auto", "Fix grammar and make it warm"),
        style("de", "Geschäftskorrespondenzvorlagen"),
        style("ar", "رسمي للعملاء"),
        style("bn", "আনুষ্ঠানিক"),
        style("fox", "🦊 Playful"),
        style("tldr", "TL;DR"),
        // A name of only spaces passes the "Untitled" fallback.
        style("blank", "   "),
        // Copied, not yet renamed.
        style("pro", "Professional"),
        style("pro2", "Professional"),
      ];
      // A Pro writer with many: past the menu's room on a short screen.
      for (let i = 1; i <= 28; i++) styles.push(style(`client-${i}`, `Client ${i}`));
      return { styles, styleId: "board" };
    }
    case "empty":
      return { styles: [], styleId: undefined };
    case "one":
      return { styles: [style("default", "Default")], styleId: "default" };
  }
}
