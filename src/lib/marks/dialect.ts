/** Which English the grammar rules follow. "auto" follows the page, then the browser. */
export type EnglishVariant = "auto" | "us" | "gb" | "au" | "ca" | "in";
export const ENGLISH_VARIANTS: readonly EnglishVariant[] = ["auto", "us", "gb", "au", "ca", "in"];

/** By region subtag: en-GB, en-AU… Anything else English is American. */
const BY_REGION: Record<string, Exclude<EnglishVariant, "auto">> = {
  us: "us",
  gb: "gb",
  uk: "gb",
  ie: "gb",
  nz: "au",
  au: "au",
  ca: "ca",
  in: "in",
};

/** The variant one English language tag names, if it names one. */
function fromTag(tag: string | undefined): Exclude<EnglishVariant, "auto"> | null {
  const [lang, region] = (tag ?? "").toLowerCase().split(/[-_]/);
  if (lang !== "en" || !region) return null;
  return BY_REGION[region] ?? null;
}

/**
 * The English the grammar rules use: the setting, else the region the Field
 * or page declares (`lang="en-GB"`), else the browser's own language, else American.
 */
export function englishVariant(
  setting: EnglishVariant,
  fieldLang: string | undefined,
  browserLang: string | undefined,
): Exclude<EnglishVariant, "auto"> {
  if (setting !== "auto") return setting;
  return fromTag(fieldLang) ?? fromTag(browserLang) ?? "us";
}
