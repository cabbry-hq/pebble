/** Word packs a writer can add next to the built-in English (Pro). */
export interface Language {
  code: string;
  /** In English, for sorting and search. */
  name: string;
  /** In the language itself. */
  native: string;
}

export const LANGUAGES: Language[] = [
  { code: "es", name: "Spanish", native: "Español" },
  { code: "fr", name: "French", native: "Français" },
  { code: "de", name: "German", native: "Deutsch" },
  { code: "pt_br", name: "Portuguese (Brazil)", native: "Português (Brasil)" },
  { code: "pt", name: "Portuguese (Portugal)", native: "Português (Portugal)" },
  { code: "it", name: "Italian", native: "Italiano" },
  { code: "nl", name: "Dutch", native: "Nederlands" },
  { code: "sv", name: "Swedish", native: "Svenska" },
  { code: "da", name: "Danish", native: "Dansk" },
  { code: "no", name: "Norwegian", native: "Norsk" },
  { code: "pl", name: "Polish", native: "Polski" },
  { code: "tr", name: "Turkish", native: "Türkçe" },
  { code: "id", name: "Indonesian", native: "Bahasa Indonesia" },
  { code: "ro", name: "Romanian", native: "Română" },
  { code: "cs", name: "Czech", native: "Čeština" },
  { code: "fi", name: "Finnish", native: "Suomi" },
  { code: "hu", name: "Hungarian", native: "Magyar" },
  { code: "el", name: "Greek", native: "Ελληνικά" },
];

export const languageByCode = (code: string) => LANGUAGES.find((l) => l.code === code);

/**
 * The pack for a page or field `lang` attribute ("fr-CA" → French), if any.
 * Brazilian Portuguese answers to "pt-BR"; plain "pt" prefers Portugal's.
 */
export function packForLang(lang: string | undefined, installed: string[]): string | undefined {
  if (!lang) return undefined;
  const [base, region] = lang.toLowerCase().split(/[-_]/);
  if (base === "pt") {
    const exact = region === "br" ? "pt_br" : "pt";
    return installed.includes(exact) ? exact : installed.find((c) => c.startsWith("pt"));
  }
  if (base === "nb" || base === "nn") return installed.includes("no") ? "no" : undefined;
  return installed.includes(base!) ? base : undefined;
}
