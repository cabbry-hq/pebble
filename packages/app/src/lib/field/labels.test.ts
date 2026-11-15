import { describe, expect, it } from "vitest";
import { labelWords, noWritingIn } from "./labels";

describe("labelWords", () => {
  it("splits at punctuation and camelCase turns", () => {
    expect(labelWords("searchField")).toEqual(["search", "field"]);
    expect(labelWords("E-mail address")).toEqual(["e", "mail", "address"]);
    expect(labelWords("user_name")).toEqual(["user", "name"]);
    expect(labelWords("given-name")).toEqual(["given", "name"]);
    expect(labelWords("")).toEqual([]);
  });
});

describe("noWritingIn", () => {
  it("stays out of boxes that hold no writing", () => {
    expect(noWritingIn(["To"])).toBe("to");
    expect(noWritingIn(["", "Search"])).toBe("search");
    expect(noWritingIn(["searchField"])).toBe("search");
    expect(noWritingIn(["E-mail address"])).toBe("address");
    expect(noWritingIn(["Your e-mail"])).toBe("e mail");
    expect(noWritingIn(["Log in"])).toBe("log in");
    expect(noWritingIn(["First name"])).toBe("name");
    expect(noWritingIn(["given-name"])).toBe("name");
    expect(noWritingIn(["tel"])).toBe("tel");
    expect(noWritingIn(["Promo code"])).toBe("code");
    expect(noWritingIn(["Reply to sam@example.com"])).toBe("an email address");
  });

  it("works in boxes for writing", () => {
    expect(noWritingIn(["Subject"])).toBeNull();
    expect(noWritingIn(["Title", "Add a title"])).toBeNull();
    expect(noWritingIn(["Message #general", "Jot something down"])).toBeNull();
    expect(noWritingIn(["Reply to the thread"])).toBeNull();
    expect(noWritingIn(["Keywords"])).toBeNull();
    expect(noWritingIn(["Add a comment", "in", "off"])).toBeNull();
    expect(noWritingIn([])).toBeNull();
  });
});
