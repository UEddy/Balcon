import { describe, expect, it } from "vitest";
import { handoverPlan } from "../src/estate/flows";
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
});
