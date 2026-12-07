import { describe, expect, it } from "vitest";
import { COPY } from "../src/copy";
import { letThemKnowMessage, toldKey } from "../src/owner/LetThemKnow";

describe("heir connection", () => {
  it("uses the agreed wording", () => {
    expect(COPY.letThemKnow.message).toBe("I've named you in Balcon. If anything ever happens to me, open this link and prove it's you.");
    expect(COPY.letThemKnow.help).toBe("Optional. Some people prefer their heirs not to know yet.");
    expect(COPY.heirLookup.intro).toBe("No number? Prove it's you with the Concordium ID app and Balcon will look for anything left to you.");
    expect(COPY.heirLookup.nothing).toBe("There's nothing for you to collect right now.");
  });

  it("links to the claim link that pre-fills step 1, and says nothing about what or how much", () => {
    const m = letThemKnowMessage("https://trybalcon.vercel.app", { index: "7001", subindex: "0" }, 2);
    expect(m.url).toBe("https://trybalcon.vercel.app/heir?v=7001&i=2");
    expect(m.text).not.toMatch(/\d|CCD|gold|valuable/i);
  });

  it("keeps told or not per valuable, under a browser key", () => {
    expect(toldKey({ index: "7001", subindex: "0" }, 2)).toBe("balcon-told:7001:0:2");
  });
});
