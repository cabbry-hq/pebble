/**
 * Sites where writers are likely to want their own voice, by the name they
 * know them by and the kind of writing done there. Pure: used by the Tips,
 * the popup and the Styles page alike.
 */

export const SITE_KINDS = ["chat", "email", "support", "sales", "freelance", "work", "social"] as const;
export type SiteKind = (typeof SITE_KINDS)[number];

export interface KnownSite {
  name: string;
  kind: SiteKind;
}

const SITES: [suffix: string, name: string, kind: SiteKind][] = [
  // Chat
  ["slack.com", "Slack", "chat"],
  ["discord.com", "Discord", "chat"],
  ["teams.microsoft.com", "Teams", "chat"],
  ["teams.live.com", "Teams", "chat"],
  ["chat.google.com", "Google Chat", "chat"],
  ["web.whatsapp.com", "WhatsApp", "chat"],
  ["web.telegram.org", "Telegram", "chat"],
  ["messenger.com", "Messenger", "chat"],
  // Email
  ["mail.google.com", "Gmail", "email"],
  ["outlook.live.com", "Outlook", "email"],
  ["outlook.office.com", "Outlook", "email"],
  ["outlook.office365.com", "Outlook", "email"],
  ["mail.yahoo.com", "Yahoo Mail", "email"],
  ["mail.proton.me", "Proton Mail", "email"],
  ["app.fastmail.com", "Fastmail", "email"],
  ["mail.superhuman.com", "Superhuman", "email"],
  ["app.hey.com", "HEY", "email"],
  // Support desks: the same kind of reply, all day
  ["zendesk.com", "Zendesk", "support"],
  ["app.intercom.com", "Intercom", "support"],
  ["freshdesk.com", "Freshdesk", "support"],
  ["secure.helpscout.net", "Help Scout", "support"],
  ["app.frontapp.com", "Front", "support"],
  ["gorgias.com", "Gorgias", "support"],
  ["app.crisp.chat", "Crisp", "support"],
  // Sales and recruiting
  ["linkedin.com", "LinkedIn", "sales"],
  ["app.hubspot.com", "HubSpot", "sales"],
  ["lightning.force.com", "Salesforce", "sales"],
  ["my.salesforce.com", "Salesforce", "sales"],
  ["app.apollo.io", "Apollo", "sales"],
  ["pipedrive.com", "Pipedrive", "sales"],
  // Writing to clients and buyers
  ["upwork.com", "Upwork", "freelance"],
  ["fiverr.com", "Fiverr", "freelance"],
  ["etsy.com", "Etsy", "freelance"],
  ["ebay.com", "eBay", "freelance"],
  ["airbnb.com", "Airbnb", "freelance"],
  // Tickets, docs and code
  ["atlassian.net", "Jira", "work"],
  ["linear.app", "Linear", "work"],
  ["notion.so", "Notion", "work"],
  ["app.asana.com", "Asana", "work"],
  ["app.clickup.com", "ClickUp", "work"],
  ["trello.com", "Trello", "work"],
  ["github.com", "GitHub", "work"],
  ["gitlab.com", "GitLab", "work"],
  // Social
  ["x.com", "X", "social"],
  ["twitter.com", "X", "social"],
  ["reddit.com", "Reddit", "social"],
  ["facebook.com", "Facebook", "social"],
  ["threads.com", "Threads", "social"],
  ["threads.net", "Threads", "social"],
  ["bsky.app", "Bluesky", "social"],
];

export function siteOf(host: string): KnownSite | null {
  for (const [suffix, name, kind] of SITES) if (host === suffix || host.endsWith(`.${suffix}`)) return { name, kind };
  return null;
}

/**
 * How each kind of site tends to sound. `register` groups kinds that sound
 * alike: one Style already serves both, so a Style per site only earns its
 * place across two registers (Slack and Gmail, not Gmail and LinkedIn).
 */
export const KIND_VOICE: Record<SiteKind, { register: string; can: string; does: string; style: string }> = {
  chat: { register: "casual", can: "stay casual", does: "stays casual", style: "Casual" },
  social: { register: "casual", can: "sound relaxed", does: "sounds relaxed", style: "Casual" },
  email: { register: "formal", can: "stay polished", does: "stays polished", style: "Professional" },
  sales: {
    register: "formal",
    can: "sound clear and confident",
    does: "sounds clear and confident",
    style: "Professional",
  },
  freelance: {
    register: "formal",
    can: "sound professional to clients",
    does: "sounds professional to clients",
    style: "Professional",
  },
  support: { register: "support", can: "sound warm and helpful", does: "sounds warm and helpful", style: "Friendly" },
  work: {
    register: "work",
    can: "stay short and to the point",
    does: "stays short and to the point",
    style: "Shorter",
  },
};

/** The pitch for a Style on this site, set against another where it's known. */
export function sitePitch(here: KnownSite, other?: KnownSite | null): { title: string; body: string } {
  const title = `A Style just for ${here.name}`;
  return other
    ? {
        title,
        body: `Rewrites on ${here.name} can ${KIND_VOICE[here.kind].can} while ${other.name} ${KIND_VOICE[other.kind].does}. Set once, no switching.`,
      }
    : {
        title,
        body: `Rewrites on ${here.name} can ${KIND_VOICE[here.kind].can}, and stay as they are everywhere else.`,
      };
}
