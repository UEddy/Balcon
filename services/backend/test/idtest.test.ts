import { describe, expect, it } from "vitest";
import { AccountAddress } from "@concordium/web-sdk";
import { IdTestService, mask, unwrapPresentation } from "../src/idtest.js";
import type { PresentationCheck } from "../src/claims.js";

const ACCOUNT = AccountAddress.fromBuffer(new Uint8Array(32).fill(3).buffer);

function chain(check: PresentationCheck) {
  const calls = { anchors: 0, presentations: [] as unknown[] };
  return {
    calls,
    chain: {
      anchorRequest: async () => {
        calls.anchors++;
        return { request: { r: calls.anchors }, anchorTx: `tx${calls.anchors}` };
      },
      checkPresentation: async (_id: string, _req: unknown, p: unknown) => {
        calls.presentations.push(p);
        return check;
      },
      credentialInfo: async () => ({ account: ACCOUNT, validFrom: "202401", validTo: "202612" }),
    },
  };
}

const OK: PresentationCheck = { ok: true, credentials: [{ kind: "account", credId: "ab", revealed: { idDocNo: "ab-12 345" } }], auditRecord: {} };
const DEC_2026 = Date.UTC(2026, 11, 5);

describe("ID app test", () => {
  it("anchors a request, verifies the answer once and masks revealed values", async () => {
    const { chain: c, calls } = chain(OK);
    const s = new IdTestService(c, "https://trybalcon.vercel.app", 5, () => DEC_2026);
    const r = await s.request("topic", "idDocNo");
    if (!r.ok) throw new Error("expected ok");
    expect(r.anchorTx).toBe("tx1");
    const report = await s.verify(r.testId, { verifiablePresentationJson: JSON.stringify({ p: 1 }) });
    expect(calls.presentations).toEqual([{ p: 1 }]);
    expect(report).toEqual({
      ok: true,
      credentials: [{ kind: "account", account: AccountAddress.toBase58(ACCOUNT), validFrom: "202401", validTo: "202612", validThisMonth: true, revealed: { idDocNo: "*****45" } }],
    });
    expect(await s.verify(r.testId, {})).toEqual({ ok: false, error: "unknown-or-expired-test" });
  });

  it("enforces the daily limit and resets it the next UTC day", async () => {
    let now = DEC_2026;
    const { chain: c, calls } = chain(OK);
    const s = new IdTestService(c, "o", 2, () => now);
    expect((await s.request("t", "idDocNo")).ok).toBe(true);
    expect((await s.request("t", "idDocNo")).ok).toBe(true);
    expect(await s.request("t", "idDocNo")).toEqual({ ok: false, error: "daily-limit" });
    expect(calls.anchors).toBe(2);
    now += 86_400_000;
    expect((await s.request("t", "idDocNo")).ok).toBe(true);
  });

  it("expires a test after 15 minutes and reports proof errors", async () => {
    let now = DEC_2026;
    const s = new IdTestService(chain({ ok: false, error: "credential expired" }).chain, "o", 5, () => now);
    const a = await s.request("t", "idDocNo");
    const b = await s.request("t", "idDocNo");
    if (!a.ok || !b.ok) throw new Error("expected ok");
    expect(await s.verify(a.testId, {})).toEqual({ ok: false, error: "credential expired" });
    now += 15 * 60_000 + 1;
    expect(await s.verify(b.testId, {})).toEqual({ ok: false, error: "unknown-or-expired-test" });
  });

  it("masks short values completely and unwraps plain objects", () => {
    expect(mask("A1")).toBe("**");
    expect(unwrapPresentation({ a: 1 })).toEqual({ a: 1 });
    expect(unwrapPresentation("{\"a\":2}")).toEqual({ a: 2 });
  });
});
