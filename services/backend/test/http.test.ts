import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { AccountAddress } from "@concordium/web-sdk";
import { ClaimRefused, type ClaimService } from "../src/claims.js";
import { createApp, type AppDeps } from "../src/http.js";
import { SpendCapReached } from "../src/spendCap.js";
import { AuthRefused } from "../src/auth.js";
import { LookupRefused } from "../src/lookup.js";
import type { YearOutcome } from "../src/x402.js";

const OWNER = AccountAddress.toBase58(AccountAddress.fromBuffer(new Uint8Array(32).fill(1).buffer));
let server: ReturnType<ReturnType<typeof createApp>["listen"]> | undefined;
afterEach(() => server?.close());

async function start(over: Partial<AppDeps> = {}) {
  const logs: string[] = [];
  const deps: AppDeps = {
    claims: {
      startClaim: async () => ({ claimId: "c1", request: { n: 1n }, anchorTx: "aa" }),
      completeClaim: async (id: string) => {
        if (id === "00000000-0000-4000-8000-000000000000") throw new ClaimRefused("no-match");
        return { heir: OWNER, requestAnchorTx: "a", auditAnchorTx: "b", attestTx: "c" };
      },
    } as unknown as ClaimService,
    sponsor: { plan: async () => ({ ok: true, kind: "init", parameter: new Uint8Array(), energy: 1n }), sign: async () => ({ transaction: { signed: true }, spendId: "00000000-0000-4000-8000-000000000001" }), submitted: (id: string) => id === "00000000-0000-4000-8000-000000000001" },
    heartbeat: { check: async () => ({ ok: true }), submit: async () => "tx" },
    reads: {
      config: () => ({ network: "testnet", executor: OWNER, moduleRef: "ab".repeat(32), setupFeeMicroCcd: "1000000000", yearlyFeeMicroCcd: "500000000", notesPublicKeyHex: "04" + "00".repeat(64) }),
      estate: async (e) => (e.index === 7001n ? ({ owner: OWNER } as never) : undefined),
      tx: async () => ({ status: "pending" }),
    },
    auth: { sessionAccount: () => undefined } as never,
    nominees: {} as never,
    notes: {} as never,
    year: {
      status: () => ({ paidUntil: null, active: false, renewOpen: true, includesSetupFee: true, dueMicroCcd: "1500000000", setupFeeMicroCcd: "1000000000", yearlyFeeMicroCcd: "500000000" }),
      pay: async () => ({ status: 402, body: { x402Version: 2, resource: { url: "u" }, accepts: [], error: "payment-required" } }),
    },
    openClaims: async (e) => (e.index === 7001n ? { opened: true, tx: "66".repeat(32) } : e.index === 7002n ? { refused: "rate-limited" } : { refused: "not-a-balcon-estate" }),
    registrySchema: async () => "AAEC",
    handover: async (token) => (token === "ab".repeat(32) ? { ok: true, plan: { valuable: "Valuable 1 of 1", steps: ["a", "b"], letter: { title: "t", body: "b" }, wording: "template", model: null, actionLogTx: null, kind: "ccd-kept-by-contract", documents: ["completion-notice"] } } : { ok: false, reason: "bad-token" }),
    paperwork: async (token, document) => (token === "ab".repeat(32) ? (document === "completion-notice" ? { ok: true, draft: { document, title: "t", body: "b", wording: "template", model: null, templateHash: "00", logHead: "11" } } : { ok: false, reason: "document-not-for-this-valuable" }) : { ok: false, reason: "not-released" }),
    heirChat: async (token, question) => (token === "ab".repeat(32) ? { ok: true, answer: { answer: "a", questionSent: question, redacted: false, wording: "template", model: null, answerHash: "22", logHead: "33" } } : token === "ee".repeat(32) ? { ok: false, reason: "rate-limited" } : { ok: false, reason: "not-released" }),
    log: (l) => logs.push(l),
    ...over,
  };
  server = createApp(deps).listen(0);
  await new Promise((r) => server!.once("listening", r));
  const base = `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
  const post = async (path: string, body: unknown, raw = false) => {
    const r = await fetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: raw ? (body as string) : JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };
  return { post, base, logs };
}

const estate = { index: "7001", subindex: "0" };

describe("http api", () => {
  it("starts declines under their own purpose and maps refusals; fallbacks are owner-set and public to read", async () => {
    const purposes: unknown[] = [];
    const { post, base } = await start({
      claims: {
        startClaim: async (...a: unknown[]) => {
          purposes.push(a[3]);
          return { claimId: "c1", request: {}, anchorTx: "aa" };
        },
        completeDecline: async () => {
          throw new ClaimRefused("no-fallback");
        },
      } as unknown as ClaimService,
      fallbacks: {
        set: async (account) => (account ? { ok: true, recordHash: "11", record: "{}" } : { ok: false, reason: "not-logged-in" }),
        list: () => [{ heir: "ab".repeat(32), record: "{}", recordHash: "11", anchorTx: null }],
      },
    });
    expect((await post("/api/declines/start", { estate, itemId: 0, connectionId: "wc" })).body).toEqual({ claimId: "c1", request: {}, anchorTx: "aa" });
    expect(purposes).toEqual(["decline"]);
    expect(await post("/api/declines/complete", { claimId: "00000000-0000-4000-8000-000000000000", presentation: {} })).toEqual({ status: 422, body: { error: "no-fallback" } });
    const choice = { kind: "charity", account: OWNER, label: "Testnet charity" };
    expect(await post("/api/estates/7001/0/fallbacks", { itemCommitmentHex: "ab".repeat(32), choice })).toEqual({ status: 401, body: { error: "not-logged-in" } });
    expect((await post("/api/estates/7001/0/fallbacks", { itemCommitmentHex: "ab".repeat(32), choice: { ...choice, label: "<b>" } })).status).toBe(400);
    expect(await (await fetch(base + "/api/estates/7001/0/fallbacks")).json()).toEqual({ fallbacks: [{ heir: "ab".repeat(32), record: "{}", recordHash: "11", anchorTx: null }] });
  });

  it("opens claims through the executor, with refusals mapped", async () => {
    const { post } = await start();
    expect(await post("/api/estates/7001/0/open-claims", {})).toEqual({ status: 200, body: { opened: true, tx: "66".repeat(32) } });
    expect((await post("/api/estates/7002/0/open-claims", {})).status).toBe(429);
    expect(await post("/api/estates/9/0/open-claims", {})).toEqual({ status: 404, body: { error: "not-a-balcon-estate" } });
  });

  it("serves paperwork drafts and heir chat answers only through a token in the body", async () => {
    const { post, base } = await start();
    expect((await post("/api/paperwork", { token: "ab".repeat(32), document: "completion-notice" })).body).toMatchObject({ title: "t", logHead: "11" });
    expect(await post("/api/paperwork", { token: "ab".repeat(32), document: "custodian-letter" })).toEqual({ status: 403, body: { error: "document-not-for-this-valuable" } });
    expect(await post("/api/paperwork", { token: "cd".repeat(32), document: "completion-notice" })).toEqual({ status: 403, body: { error: "not-released" } });
    expect((await post("/api/paperwork", { token: "ab".repeat(32), document: "anything" })).status).toBe(400);
    expect((await post("/api/heir-chat", { token: "ab".repeat(32), question: "How do I collect it?" })).body).toMatchObject({ answer: "a", answerHash: "22" });
    expect(await post("/api/heir-chat", { token: "cd".repeat(32), question: "q" })).toEqual({ status: 403, body: { error: "not-released" } });
    expect(await post("/api/heir-chat", { token: "ee".repeat(32), question: "q" })).toEqual({ status: 429, body: { error: "rate-limited" } });
    expect((await post("/api/heir-chat", { token: "ab".repeat(32), question: "x".repeat(601) })).status).toBe(400);
    expect((await post("/api/heir-chat", { token: "ab".repeat(32), question: "q", extra: 1 })).status).toBe(400);
    expect((await fetch(`${base}/api/heir-chat`)).status).toBe(404);
  });

  it("serves the handover plan for a token in the body only", async () => {
    const { post, base } = await start();
    expect((await post("/api/handover", { token: "ab".repeat(32) })).body).toMatchObject({ valuable: "Valuable 1 of 1", wording: "template" });
    expect(await post("/api/handover", { token: "cd".repeat(32) })).toEqual({ status: 401, body: { error: "bad-token" } });
    expect((await post("/api/handover", { token: "short" })).status).toBe(400);
    expect((await fetch(`${base}/api/handover?token=${"ab".repeat(32)}`)).status).toBe(404);
  });

  it("starts a claim and serialises bigints", async () => {
    const { post } = await start();
    expect(await post("/api/claims/start", { estate, itemId: 0, connectionId: "topic" })).toEqual({ status: 200, body: { claimId: "c1", request: { n: 1 }, anchorTx: "aa" } });
  });

  it("refuses a claim completion that carries a payout account", async () => {
    const { post } = await start();
    const r = await post("/api/claims/complete", { claimId: crypto.randomUUID(), presentation: {}, payoutAccount: OWNER });
    expect(r).toEqual({ status: 400, body: { error: "bad-request" } });
  });

  it("maps a claim refusal to 422 with its reason", async () => {
    const { post } = await start();
    expect(await post("/api/claims/complete", { claimId: "00000000-0000-4000-8000-000000000000", presentation: {} })).toEqual({ status: 422, body: { error: "no-match" } });
  });

  it("returns 403 or 429 for sponsor refusals and never signs them", async () => {
    let signed = 0;
    for (const [reason, status] of [["not-owner", 403], ["rate-limited", 429]] as const) {
      const { post } = await start({ sponsor: { plan: async () => ({ ok: false, reason }), sign: async () => { signed++; return { transaction: {}, spendId: "x" }; } } });
      const r = await post("/api/sponsor", { kind: "update", sender: OWNER, estate, entrypoint: "checkIn", parameterHex: "" });
      expect(r).toEqual({ status, body: { error: reason } });
      server!.close();
    }
    expect(signed).toBe(0);
  });

  it("passes the session account to the heartbeat check and answers 401 when logged out", async () => {
    const seen: (string | undefined)[] = [];
    const { post } = await start({
      auth: { sessionAccount: (t: string | undefined) => (t ? OWNER : undefined) } as never,
      heartbeat: { check: async (_r, account) => (seen.push(account), { ok: false, reason: "not-logged-in" }), submit: async () => "tx" },
    });
    expect(await post("/api/heartbeat", { estate, nonce: "0", expiryMs: "1", signatureHex: "00".repeat(64) })).toEqual({ status: 401, body: { error: "not-logged-in" } });
    expect(seen).toEqual([undefined]);
  });

  it("does not submit a heartbeat that fails the checks", async () => {
    let submitted = 0;
    const { post } = await start({ heartbeat: { check: async () => ({ ok: false, reason: "bad-signature" }), submit: async () => { submitted++; return "tx"; } } });
    const r = await post("/api/heartbeat", { estate, nonce: "0", expiryMs: "1", signatureHex: "00".repeat(64) });
    expect(r).toEqual({ status: 403, body: { error: "bad-signature" } });
    expect(submitted).toBe(0);
  });

  it("answers malformed JSON with 400 and unknown routes with 404", async () => {
    const { post } = await start();
    expect(await post("/api/sponsor", "{not json", true)).toEqual({ status: 400, body: { error: "bad-request" } });
    expect(await post("/api/nope", {})).toEqual({ status: 404, body: { error: "not-found" } });
  });

  it("logs every refused claim, decline and lookup with its reason only, never the presentation", async () => {
    const secret = "AB123456";
    const refuse = async () => {
      throw new ClaimRefused("identity-credential", 'Request statement does not include "identity" source');
    };
    const { post, logs } = await start({
      claims: { completeClaim: refuse, completeDecline: refuse } as unknown as ClaimService,
      lookup: { start: async () => ({ lookupId: "l", request: {}, anchorTx: "a" }), complete: async () => { throw new LookupRefused("statement-mismatch", "Mismatch found when comparing atomic statements"); } },
    });
    const presentation = { idDocNo: secret };
    const claimId = "00000000-0000-4000-8000-000000000002";
    expect(await post("/api/claims/complete", { claimId, presentation })).toEqual({ status: 422, body: { error: "identity-credential" } });
    expect(await post("/api/declines/complete", { claimId, presentation })).toEqual({ status: 422, body: { error: "identity-credential" } });
    expect(await post("/api/lookup/complete", { lookupId: claimId, presentation })).toEqual({ status: 422, body: { error: "statement-mismatch" } });
    expect(logs).toEqual([
      'refused POST /api/claims/complete: identity-credential: Request statement does not include "identity" source',
      'refused POST /api/declines/complete: identity-credential: Request statement does not include "identity" source',
      "refused POST /api/lookup/complete: statement-mismatch: Mismatch found when comparing atomic statements",
    ]);
    expect(logs.join()).not.toContain(secret);
  });

  it("hides internal errors from the client and logs them", async () => {
    const { post, logs } = await start({ heartbeat: { check: async () => { throw new Error("node down"); }, submit: async () => "tx" } });
    expect(await post("/api/heartbeat", { estate, nonce: "0", expiryMs: "1", signatureHex: "00".repeat(64) })).toEqual({ status: 500, body: { error: "internal" } });
    expect(logs.join()).toContain("node down");
  });

  it("serves the ID app test routes only when enabled", async () => {
    const off = await start();
    expect(await off.post("/api/idtest/request", { connectionId: "t" })).toEqual({ status: 404, body: { error: "not-found" } });
    server!.close();
    const idtest = {
      request: async () => ({ ok: false, error: "daily-limit" }),
      verify: async () => ({ ok: true }),
    } as unknown as NonNullable<AppDeps["idtest"]>;
    const on = await start({ idtest });
    expect(await on.post("/api/idtest/request", { connectionId: "t" })).toEqual({ status: 429, body: { error: "daily-limit" } });
    expect(await on.post("/api/idtest/request", { connectionId: "t", attribute: "firstName" })).toEqual({ status: 400, body: { error: "bad-request" } });
    expect(await on.post("/api/idtest/verify", { testId: crypto.randomUUID(), presentation: {} })).toEqual({ status: 200, body: { ok: true } });
  });

  it("does not trust forwarding headers", () => {
    const app = createApp({} as AppDeps);
    expect(app.get("trust proxy")).toBe(false);
  });

  it("answers 429 daily-cap when the sponsor's daily spend is used up", async () => {
    const { post } = await start({ heartbeat: { check: async () => ({ ok: true }), submit: async () => { throw new SpendCapReached(); } } });
    expect(await post("/api/heartbeat", { estate, nonce: "0", expiryMs: "1", signatureHex: "00".repeat(64) })).toEqual({ status: 429, body: { error: "daily-cap" } });
  });

  const paid: YearOutcome = { status: 200, body: { paidUntil: "2027-12-06T00:00:00.000Z", txHash: "ab" }, memoHex: "78", paymentResponse: { success: true, transaction: "ab", network: "ccd:x" } };
  const unpaid: YearOutcome = { status: 402, body: { x402Version: 2, resource: { url: "u" }, accepts: [], error: "payment-required" } as never };

  it("answers an unpaid year with 402 and a PAYMENT-REQUIRED header, and reads X-PAYMENT or PAYMENT-SIGNATURE", async () => {
    const seen: (string | undefined)[] = [];
    const { base } = await start({
      year: {
        status: () => ({ paidUntil: null, active: false, renewOpen: true, includesSetupFee: true, dueMicroCcd: "1500000000", setupFeeMicroCcd: "1000000000", yearlyFeeMicroCcd: "500000000" }),
        pay: async (_a, h) => (seen.push(h), h ? paid : unpaid),
      },
    });
    const url = `${base}/api/owners/${OWNER}/year`;
    const r1 = await fetch(url, { method: "POST" });
    expect(r1.status).toBe(402);
    expect(JSON.parse(Buffer.from(r1.headers.get("payment-required")!, "base64").toString())).toEqual(await r1.json());
    const r2 = await fetch(url, { method: "POST", headers: { "X-PAYMENT": "e30=" } });
    expect(r2.status).toBe(200);
    expect(await r2.json()).toEqual({ paidUntil: "2027-12-06T00:00:00.000Z", txHash: "ab" });
    expect(JSON.parse(Buffer.from(r2.headers.get("payment-response")!, "base64").toString())).toEqual({ success: true, transaction: "ab", network: "ccd:x" });
    await fetch(url, { method: "POST", headers: { "PAYMENT-SIGNATURE": "e30x" } });
    expect(seen).toEqual([undefined, "e30=", "e30x"]);
    expect((await fetch(base + "/api/owners/x/year", { method: "POST" })).status).toBe(400);
    expect(await (await fetch(url)).json()).toEqual({ paidUntil: null, active: false, renewOpen: true, includesSetupFee: true, dueMicroCcd: "1500000000", setupFeeMicroCcd: "1000000000", yearlyFeeMicroCcd: "500000000" });
  });

  it("links a passkey with the paid transfer's memo, and keeps the year paid if linking fails", async () => {
    const asked: unknown[] = [];
    const auth = {
      registerWithPayment: async (r: { id: string }, p: unknown) => {
        asked.push(p);
        if (r.id === "bad") throw new AuthRefused("memo-mismatch");
        return { account: OWNER, token: "cd".repeat(32) };
      },
    } as never;
    const { base } = await start({ auth, year: { status: () => ({ paidUntil: null, active: false, renewOpen: true, includesSetupFee: true, dueMicroCcd: "1500000000", setupFeeMicroCcd: "1000000000", yearlyFeeMicroCcd: "500000000" }), pay: async (_a, h) => (h ? paid : unpaid) } });
    const send = (id: string, header = true) =>
      fetch(`${base}/api/owners/${OWNER}/year`, {
        method: "POST",
        headers: { "content-type": "application/json", ...(header ? { "X-PAYMENT": "e30=" } : {}) },
        body: JSON.stringify({ passkey: { id, rawId: id, type: "public-key", response: {} } }),
      });
    const ok = await send("good");
    expect(await ok.json()).toEqual({ paidUntil: "2027-12-06T00:00:00.000Z", txHash: "ab", passkey: "linked", account: OWNER });
    expect(ok.headers.get("set-cookie")).toMatch(/^balcon_session=/);
    expect(asked).toEqual([{ payer: OWNER, memoHex: "78" }]);
    const bad = await send("bad");
    expect(bad.status).toBe(200);
    expect(await bad.json()).toEqual({ paidUntil: "2027-12-06T00:00:00.000Z", txHash: "ab", passkey: "memo-mismatch" });
    expect(bad.headers.get("set-cookie")).toBeNull();
    // No passkey is linked without a payment.
    expect((await send("good", false)).status).toBe(402);
    expect(asked).toHaveLength(2);
  });

  it("gates nominee creation on the session cookie and never echoes the value", async () => {
    const tokens: (string | undefined)[] = [];
    const auth = { sessionAccount: (t: string | undefined) => (tokens.push(t), t === "ab".repeat(32) ? OWNER : undefined) } as never;
    const nominees = { estateOwner: async () => AccountAddress.fromBase58(OWNER), yearActive: () => true, putSecret: () => {}, limit: () => true };
    const { base } = await start({ auth, nominees });
    const send = (cookie?: string) =>
      fetch(base + "/api/estates/7001/0/nominees", { method: "POST", headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: JSON.stringify({ attribute: "idDocNo", value: "ab 123" }) });
    expect((await send()).status).toBe(401);
    const ok = await send(`balcon_session=${"ab".repeat(32)}`);
    const body = (await ok.json()) as { normalised: string };
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toBe("no-store");
    expect(body.normalised).toBe("AB123");
    expect(JSON.stringify(body)).not.toContain("ab 123");
    expect(tokens).toEqual([undefined, "ab".repeat(32)]);
  });

  it("maps passkey refusals to 401 and sets the session cookie on login", async () => {
    const auth = {
      login: async (r: { id: string }) => {
        if (r.id === "bad") throw new AuthRefused("passkey-not-verified");
        return { account: OWNER, token: "cd".repeat(32) };
      },
    } as never;
    const { base, post } = await start({ auth });
    const resp = { id: "bad", rawId: "bad", type: "public-key", response: {} };
    expect(await post("/api/auth/login", { response: resp })).toEqual({ status: 401, body: { error: "passkey-not-verified" } });
    const ok = await fetch(base + "/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ response: { ...resp, id: "good" } }) });
    expect(ok.headers.get("set-cookie")).toMatch(/^balcon_session=c{1}d.*HttpOnly; Secure; SameSite=Strict/);
  });

  it("serves public reads: config, estate view (404 for other contracts) and transaction status", async () => {
    const { base } = await start();
    expect(await (await fetch(base + "/api/config")).json()).toMatchObject({ network: "testnet", setupFeeMicroCcd: "1000000000", yearlyFeeMicroCcd: "500000000" });
    expect((await fetch(base + "/api/estates/7001/0")).status).toBe(200);
    expect((await fetch(base + "/api/estates/1/0")).status).toBe(404);
    expect(await (await fetch(base + "/api/tx/" + "ab".repeat(32))).json()).toEqual({ status: "pending" });
    expect((await fetch(base + "/api/tx/xyz")).status).toBe(400);
  });
});
