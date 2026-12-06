import { describe, expect, it } from "vitest";
import { askHeirGuide, handoverPlan, paperworkDraft } from "../src/estate/flows";
import { handoverToken, saveHandoverToken } from "../src/heir/handoverToken";

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
};
const estate = { index: "7001", subindex: "0" };
const TOKEN = "ab".repeat(32);

describe("handover plan (heir)", () => {
  it("keeps one token per valuable and ignores anything that is not a token", () => {
    const s = memory();
    saveHandoverToken(s, estate, 0, TOKEN);
    saveHandoverToken(s, estate, 1, "<script>");
    expect(handoverToken(s, estate, 0)).toBe(TOKEN);
    expect(handoverToken(s, estate, 1)).toBeUndefined();
    expect(handoverToken(s, { index: "7002", subindex: "0" }, 0)).toBeUndefined();
  });

  it("sends the token in the body to POST /api/handover and checks the answer's shape", async () => {
    const calls: { path: string; body: unknown }[] = [];
    const plan = { valuable: "Valuable 1 of 1", steps: ["a", "b"], letter: { title: "t", body: "b" }, wording: "template", model: null, actionLogTx: null };
    const api = {
      get: async () => ({ status: 200, body: {} }),
      post: async (path: string, body: unknown) => (calls.push({ path, body }), { status: 200, body: plan }),
    };
    expect(await handoverPlan(api as never, TOKEN)).toEqual(plan);
    expect(calls).toEqual([{ path: "/api/handover", body: { token: TOKEN } }]);
    await expect(handoverPlan(api as never, "nope")).rejects.toThrow("bad-token");
    const bad = { ...api, post: async () => ({ status: 200, body: { steps: [1] } }) };
    await expect(handoverPlan(bad as never, TOKEN)).rejects.toThrow("unexpected-answer");
  });

  it("asks for paperwork and heir answers with the token in the body, and checks their shape", async () => {
    const calls: { path: string; body: unknown }[] = [];
    const answers: Record<string, unknown> = {
      "/api/paperwork": { document: "custodian-letter", title: "t", body: "b", wording: "template", model: null, logHead: "11".repeat(32) },
      "/api/heir-chat": { answer: "a", questionSent: "q", redacted: false, wording: "template", model: null, answerHash: "22".repeat(32), logHead: "33".repeat(32) },
    };
    const api = { get: async () => ({ status: 200, body: {} }), post: async (path: string, body: unknown) => (calls.push({ path, body }), { status: 200, body: answers[path] }) };
    expect((await paperworkDraft(api as never, TOKEN, "custodian-letter")).title).toBe("t");
    expect((await askHeirGuide(api as never, TOKEN, "  How do I collect it?  ")).answerHash).toBe("22".repeat(32));
    expect(calls).toEqual([
      { path: "/api/paperwork", body: { token: TOKEN, document: "custodian-letter" } },
      { path: "/api/heir-chat", body: { token: TOKEN, question: "How do I collect it?" } },
    ]);
    await expect(askHeirGuide(api as never, TOKEN, "   ")).rejects.toThrow("bad-question");
    await expect(askHeirGuide(api as never, TOKEN, "x".repeat(601))).rejects.toThrow("bad-question");
    await expect(askHeirGuide(api as never, "nope", "q")).rejects.toThrow("bad-token");
    const bad = { ...api, post: async () => ({ status: 200, body: { answer: "a", questionSent: "q", answerHash: "nope" } }) };
    await expect(askHeirGuide(bad as never, TOKEN, "q")).rejects.toThrow("unexpected-answer");
  });
});
