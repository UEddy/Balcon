import { describe, expect, it } from "vitest";
import { COPY } from "../src/copy";
import { backupHeirs, heirTelegramLink, letThemKnowMessage, toldKey } from "../src/owner/LetThemKnow";

describe("heir connection", () => {
  it("uses the agreed wording", () => {
    expect(COPY.letThemKnow.message).toBe("I've named you in Balcon. If anything ever happens to me, open this link and prove it's you.");
    expect(COPY.letThemKnow.help).toBe("Optional. Some people prefer their heirs not to know yet.");
    expect(COPY.heirLookup.intro).toBe("No number? Prove it's you with the Concordium Wallet app and Balcon will look for anything left to you.");
    expect(COPY.heirLookup.nothing).toBe("There's nothing for you to collect right now.");
  });

  it("links to the claim link that pre-fills step 1, and says nothing about what or how much", () => {
    const m = letThemKnowMessage("https://trybalcon.vercel.app", { index: "7001", subindex: "0" }, 2);
    expect(m.url).toBe("https://trybalcon.vercel.app/heir?v=7001&i=2");
    expect(m.text).not.toMatch(/\d|CCD|gold|valuable/i);
  });

  it("with Telegram on, sends a one-time bot link for that heir's slot, and still says nothing about what or how much", async () => {
    const calls: { path: string; body: unknown }[] = [];
    const api = {
      get: async () => ({ status: 404, body: {}, headers: new Headers() }),
      post: async (path: string, body: unknown) => (calls.push({ path, body }), { status: 200, body: { url: "https://t.me/BalconBot?start=abc" }, headers: new Headers() }),
    };
    const m = await heirTelegramLink(api, { index: "7001", subindex: "0" }, "ab".repeat(32));
    expect(calls).toEqual([{ path: "/api/estates/7001/0/telegram/heir-link", body: { commitmentHex: "ab".repeat(32) } }]);
    expect(m).toEqual({ text: COPY.letThemKnow.messageTelegram, url: "https://t.me/BalconBot?start=abc" });
    expect(m.text).not.toMatch(/\d|CCD|gold|valuable/i);
  });

  it("finds backup heirs in the public fallback records", () => {
    const rec = (kind: string, c: string) => JSON.stringify({ v: "balcon:fallback:v1", contract: "7001,0", heir: "aa", ifDeclined: { kind, commitment: c } });
    expect(backupHeirs([{ heir: "aa", record: rec("backup", "bb") }, { heir: "cc", record: rec("other-heir", "aa") }, { heir: "dd", record: "{" }])).toEqual([{ commitmentHex: "bb", forHeir: "aa" }]);
  });

  it("keeps told or not per valuable, under a browser key", () => {
    expect(toldKey({ index: "7001", subindex: "0" }, 2)).toBe("balcon-told:7001:0:2");
  });
});
