import { describe, expect, it } from "vitest";
import { englishVariant } from "./dialect";

describe("englishVariant", () => {
  it("uses the setting when it isn't automatic", () => {
    expect(englishVariant("gb", "en-US", "en-US")).toBe("gb");
  });
  it("follows the Field or page, then the browser", () => {
    expect(englishVariant("auto", "en-GB", "en-US")).toBe("gb");
    expect(englishVariant("auto", "en_au", undefined)).toBe("au");
    expect(englishVariant("auto", "en", "en-IN")).toBe("in");
    expect(englishVariant("auto", "fr-CA", "en-CA")).toBe("ca");
  });
  it("falls back to American", () => {
    expect(englishVariant("auto", undefined, "de-DE")).toBe("us");
    expect(englishVariant("auto", "en-ZA", undefined)).toBe("us");
  });
});
