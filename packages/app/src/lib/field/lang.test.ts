import { describe, expect, it } from "vitest";
import { langOf } from "./lang";

/** Just enough of an element: a `lang`, a parent, and the root it sits in. */
interface Fake {
  lang?: string;
  parent?: Fake;
  root?: { host?: Fake };
}
const el = (f: Fake): Element => {
  const self = {
    closest: () => {
      for (let at: Fake | undefined = f; at; at = at.parent) if (at.lang !== undefined) return node(at);
      return null;
    },
    getRootNode: () => ({ host: f.root?.host && el(f.root.host) }),
  };
  return self as unknown as Element;
};
const node = (f: Fake) => ({ getAttribute: () => f.lang ?? null });

describe("langOf", () => {
  it("finds the nearest lang", () => {
    expect(langOf(el({ parent: { lang: "fr" } }))).toBe("fr");
  });

  it("looks out through the shadow roots a Field sits in", () => {
    const page = { lang: "en-GB" };
    const host = { parent: page };
    expect(langOf(el({ root: { host } }))).toBe("en-GB");
    expect(langOf(el({ root: { host: { root: { host: { parent: { lang: "de" } } } } } }))).toBe("de");
  });

  it("is undefined when nothing says", () => {
    expect(langOf(el({ root: {} }))).toBeUndefined();
  });
});
