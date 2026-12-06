import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { AccountAddress, CcdAmount, ContractAddress, ContractName, Energy, EntrypointName, Parameter, ReceiveName, SequenceNumber, TransactionExpiry } from "@concordium/web-sdk";
import { Transaction } from "@concordium/web-sdk/transactions";
import type { Api, ApiResponse } from "../src/estate/api";
import { FlowError, checkIn, createEstate, paySetupFee, registerPasskey, saveMap, waitForTx, type FlowWallet } from "../src/estate/flows";

const EXECUTOR = AccountAddress.toBase58(AccountAddress.fromBuffer(new Uint8Array(32).fill(1).buffer));
const OWNER = AccountAddress.toBase58(AccountAddress.fromBuffer(new Uint8Array(32).fill(2).buffer));
const CONFIG = { network: "testnet", executor: EXECUTOR, moduleRef: "ab".repeat(32), setupFeeMicroCcd: "5000000" };
const ESTATE = { index: "7001", subindex: "0" };
const W = { sleep: async () => {}, tries: 5, intervalMs: 0 };
const ACCEPTS = { scheme: "exact-txhash", network: "ccd:4221332d34e1694168c2a0c0b3fd0f27", asset: "CCD", amount: "5000000", payTo: EXECUTOR, maxTimeoutSeconds: 600, extra: {} };

const res = (status: number, body: unknown): ApiResponse => ({ status, body, headers: new Headers() });

function signable() {
  const sender = AccountAddress.fromBase58(OWNER);
  const tx = Transaction.updateContract(
    { amount: CcdAmount.zero(), address: ContractAddress.create(7001n, 0n), receiveName: ReceiveName.create(ContractName.fromString("balcon_estate"), EntrypointName.fromString("checkIn")), message: Parameter.empty() },
    Energy.create(30_000n),
  ).addMetadata({ sender, nonce: SequenceNumber.create(1n), expiry: TransactionExpiry.futureMinutes(5) }).build();
  return JSON.parse(JSON.stringify(Transaction.toJSON(tx), (_k, v) => (typeof v === "bigint" ? Number(v) : v)));
}

function fakeApi(routes: (method: string, path: string, body: unknown, headers: Record<string, string>) => ApiResponse) {
  const calls: { method: string; path: string; body: unknown; headers: Record<string, string> }[] = [];
  const api: Api = {
    get: async (path) => (calls.push({ method: "GET", path, body: undefined, headers: {} }), routes("GET", path, undefined, {})),
    post: async (path, body, headers = {}) => (calls.push({ method: "POST", path, body, headers }), routes("POST", path, body, headers)),
  };
  return { api, calls };
}

function fakeWallet(): FlowWallet & { log: string[] } {
  const log: string[] = [];
  return {
    log,
    account: () => OWNER,
    sendSponsored: async () => (log.push("sponsored"), "11".repeat(32)),
    sendTransfer: async (to, amount) => (log.push(`transfer ${to} ${amount}`), "22".repeat(32)),
    signMessage: async (m) => (log.push(`sign ${m}`), { 0: { 0: "aa".repeat(64) } }),
  };
}

describe("owner flows", () => {
  it("pays the setup fee over x402 and retries with PAYMENT-SIGNATURE until finalized", async () => {
    let attempts = 0;
    const { api, calls } = fakeApi((m, path, _b, headers) => {
      if (path === "/api/config") return res(200, CONFIG);
      if (!headers["PAYMENT-SIGNATURE"]) return res(402, { x402Version: 2, accepts: [ACCEPTS], error: "payment-required" });
      return ++attempts < 3 ? res(402, { error: "not-finalized" }) : res(200, { setup: "paid", txHash: "22".repeat(32) });
    });
    const wallet = fakeWallet();
    expect(await paySetupFee(api, wallet, ESTATE, W)).toEqual({ txHash: "22".repeat(32), alreadyPaid: false });
    expect(wallet.log).toEqual([`transfer ${EXECUTOR} 5000000`]);
    const paid = calls.filter((c) => c.headers["PAYMENT-SIGNATURE"]);
    expect(paid).toHaveLength(3);
    expect(JSON.parse(atob(paid[0]!.headers["PAYMENT-SIGNATURE"]!))).toEqual({ x402Version: 2, accepted: ACCEPTS, payload: { txHash: "22".repeat(32) } });
  });

  it("never pays requirements that differ from the published executor or fee", async () => {
    for (const bad of [{ payTo: OWNER }, { amount: "50000000" }, { scheme: "exact" }, { network: "ccd:9dd9ca4d19e9393877d2c44b70f89acb" }]) {
      const { api } = fakeApi((_m, path) => (path === "/api/config" ? res(200, CONFIG) : res(402, { accepts: [{ ...ACCEPTS, ...bad }] })));
      const wallet = fakeWallet();
      await expect(paySetupFee(api, wallet, ESTATE, W)).rejects.toThrow("unexpected-payment-requirements");
      expect(wallet.log).toEqual([]);
    }
  });

  it("stops on a refused payment instead of retrying", async () => {
    const { api } = fakeApi((_m, path, _b, h) => (path === "/api/config" ? res(200, CONFIG) : h["PAYMENT-SIGNATURE"] ? res(402, { error: "wrong-payer" }) : res(402, { accepts: [ACCEPTS] })));
    await expect(paySetupFee(api, fakeWallet(), ESTATE, W)).rejects.toThrow("payment-refused: wrong-payer");
  });

  it("creates the estate naming the published executor and returns the new contract", async () => {
    const { api, calls } = fakeApi((_m, path) => {
      if (path === "/api/config") return res(200, CONFIG);
      if (path === "/api/sponsor") return res(200, { transaction: signable() });
      return res(200, { status: "finalized", success: true, contract: ESTATE });
    });
    const r = await createEstate(api, fakeWallet(), { checkinIntervalMs: 60_000n, challengePeriodMs: 120_000n, maxHeartbeatStreak: 3, heartbeatKeyHex: null }, W);
    expect(r.estate).toEqual(ESTATE);
    const sponsor = calls.find((c) => c.path === "/api/sponsor")!.body as { kind: string; sender: string; parameterHex: string };
    expect(sponsor.kind).toBe("init");
    expect(sponsor.sender).toBe(OWNER);
    expect(sponsor.parameterHex.startsWith("01".repeat(32))).toBe(true);
  });

  it("saves the whole map in one editItems call carrying the total CCD", async () => {
    const { api, calls } = fakeApi((_m, path) => (path === "/api/sponsor" ? res(200, { transaction: signable() }) : res(200, { status: "finalized", success: true, contract: null })));
    const wallet = fakeWallet();
    await saveMap(api, wallet, ESTATE, [
      { kind: "Ccd", nomineeCommitmentHex: "01".repeat(32), sealedHashHex: "00".repeat(32), amountMicroCcd: 2_000_000n },
      { kind: "Ccd", nomineeCommitmentHex: "02".repeat(32), sealedHashHex: "00".repeat(32), amountMicroCcd: 3_000_000n },
      { kind: "OffChain", nomineeCommitmentHex: "03".repeat(32), sealedHashHex: "00".repeat(32), amountMicroCcd: 0n },
    ], W);
    const sponsorCalls = calls.filter((c) => c.path === "/api/sponsor");
    expect(sponsorCalls).toHaveLength(1);
    expect(sponsorCalls[0]!.body).toMatchObject({ kind: "update", entrypoint: "editItems", amountMicroCcd: "5000000", estate: ESTATE });
    expect(wallet.log).toEqual(["sponsored"]);
    await expect(saveMap(api, wallet, ESTATE, [], W)).rejects.toThrow("empty-map");
    await checkIn(api, wallet, ESTATE, W);
    expect(calls.filter((c) => c.path === "/api/sponsor").at(-1)!.body).toMatchObject({ entrypoint: "checkIn", parameterHex: "" });
  });

  it("sets the heartbeat key with one sponsored wallet call, and clears it with None", async () => {
    const { setHeartbeatKey } = await import("../src/estate/flows");
    const { api, calls } = fakeApi((_m, path) => (path === "/api/sponsor" ? res(200, { transaction: signable() }) : res(200, { status: "finalized", success: true, contract: null })));
    const wallet = fakeWallet();
    await setHeartbeatKey(api, wallet, ESTATE, "ab".repeat(32), W);
    await setHeartbeatKey(api, wallet, ESTATE, null, W);
    const bodies = calls.filter((c) => c.path === "/api/sponsor").map((c) => c.body);
    expect(bodies).toMatchObject([
      { kind: "update", entrypoint: "setHeartbeatKey", parameterHex: "01" + "ab".repeat(32), estate: ESTATE },
      { kind: "update", entrypoint: "setHeartbeatKey", parameterHex: "00", estate: ESTATE },
    ]);
    expect(wallet.log).toEqual(["sponsored", "sponsored"]);
  });

  it("one-tap check-in signs nonce and expiry, posts to /api/heartbeat and waits, with no wallet", async () => {
    const { sendHeartbeat, HEARTBEAT_EXPIRY_MS } = await import("../src/estate/flows");
    const { api, calls } = fakeApi((_m, path) => (path === "/api/heartbeat" ? res(200, { tx: "ee".repeat(32) }) : res(200, { status: "finalized", success: true, contract: null })));
    const signed: [bigint, bigint][] = [];
    const tx = await sendHeartbeat(api, ESTATE, 4n, async (n, e) => (signed.push([n, e]), "11".repeat(64)), () => 1_000, W);
    expect(tx).toBe("ee".repeat(32));
    expect(signed).toEqual([[4n, BigInt(1_000 + HEARTBEAT_EXPIRY_MS)]]);
    expect(calls[0]).toMatchObject({ path: "/api/heartbeat", body: { estate: ESTATE, nonce: "4", expiryMs: String(1_000 + HEARTBEAT_EXPIRY_MS), signatureHex: "11".repeat(64) } });
    expect(calls[1]!.path).toBe(`/api/tx/${"ee".repeat(32)}`);
  });

  it("registers a passkey with the ceremony first, then the wallet signing the exact binding message", async () => {
    const { api, calls } = fakeApi((_m, path) =>
      path === "/api/auth/register/options" ? res(200, { options: { challenge: "c1" }, walletMessage: "Balcon: add a passkey" }) : res(200, { account: OWNER }),
    );
    const wallet = fakeWallet();
    const order: string[] = [];
    const account = await registerPasskey(api, { ...wallet, signMessage: async (m) => (order.push("sign"), wallet.signMessage(m)) }, {
      startRegistration: async (o) => (order.push(`ceremony ${o.optionsJSON.challenge}`), { id: "pk" } as never),
      startAuthentication: async () => ({}) as never,
    });
    expect(account).toBe(OWNER);
    expect(order).toEqual(["ceremony c1", "sign"]);
    expect(wallet.log).toEqual(["sign Balcon: add a passkey"]);
    expect(calls.at(-1)!.body).toMatchObject({ response: { id: "pk" }, walletSignature: { 0: { 0: "aa".repeat(64) } } });
  });

  it("reports a rejected transaction and a timeout", async () => {
    const rejected = fakeApi(() => res(200, { status: "finalized", success: false, rejectReason: "RejectedReceive" }));
    await expect(waitForTx(rejected.api, "aa".repeat(32), W)).rejects.toThrow("transaction-rejected: RejectedReceive");
    const pending = fakeApi(() => res(200, { status: "pending" }));
    await expect(waitForTx(pending.api, "aa".repeat(32), W)).rejects.toBeInstanceOf(FlowError);
  });
});

describe("sealed note flow", () => {
  it("seals in the browser, sends only sealed bytes, and checks the stored hash", async () => {
    const { sealAndStoreNote } = await import("../src/estate/flows");
    const { toNewItems } = await import("../src/owner/MapEditor");
    const { generateKeyPairSync } = await import("node:crypto");
    const { loadNotesKey } = await import("../../../services/backend/src/notes");
    const key = await loadNotesKey(generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ type: "pkcs8", format: "der" }).toString("base64"));
    const pub = Buffer.from(key.publicRaw).toString("hex");
    let sent: { commitmentHex: string; sealedBase64: string } | undefined;
    const { api, calls } = fakeApi((_m, _p, body) => {
      sent = body as typeof sent;
      const h = createHash("sha256").update(Buffer.from(sent!.sealedBase64, "base64")).digest("hex");
      return res(200, { sealedHashHex: h });
    });
    const hash = await sealAndStoreNote(api, pub, ESTATE, "09".repeat(32), "Fake demo note: deed at the lawyer's office.");
    expect(calls[0]!.path).toBe("/api/estates/7001/0/notes");
    expect(Buffer.from(sent!.sealedBase64, "base64").toString("utf8")).not.toContain("deed");
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    const items = toNewItems([{ label: "Deed", kind: "OffChain", amountMicroCcd: 0n, attribute: "idDocNo", normalised: "A1", commitmentHex: "09".repeat(32), sealedHashHex: hash }]);
    expect(items[0]!.sealedHashHex).toBe(hash);

    const before = calls.length;
    await expect(sealAndStoreNote(api, pub, ESTATE, "09".repeat(32), "password: hunter2")).rejects.toThrow("note-secret-words");
    expect(calls.length).toBe(before);
    const liar = fakeApi(() => res(200, { sealedHashHex: "00".repeat(32) }));
    await expect(sealAndStoreNote(liar.api, pub, ESTATE, "09".repeat(32), "x")).rejects.toThrow("note-hash-mismatch");
  });
});

describe("heir flow", () => {
  it("anchors, asks the ID app, then completes the claim with the app's answer", async () => {
    const { claimItem } = await import("../src/estate/flows");
    const { readClaimLink, claimLinkPath } = await import("../src/heir/claimLink");
    const { api, calls } = fakeApi((_m, path) =>
      path === "/api/claims/start" ? res(200, { claimId: "c-1", request: { r: 1 } }) : res(200, { heir: OWNER, requestAnchorTx: "a", auditAnchorTx: "b", attestTx: "c" }),
    );
    const steps: string[] = [];
    const r = await claimItem(api, { connectionId: () => "topic", requestPresentationV1: async (req) => ({ answer: req }) }, ESTATE, 2, (s) => steps.push(s));
    expect(r.heir).toBe(OWNER);
    expect(steps).toEqual(["anchoring", "waiting-for-app", "checking"]);
    expect(calls.map((c) => c.body)).toEqual([{ estate: ESTATE, itemId: 2, connectionId: "topic" }, { claimId: "c-1", presentation: { answer: { r: 1 } } }]);
    expect(readClaimLink("?v=7001&i=3")).toEqual({ estate: ESTATE, itemId: 3 });
    expect(claimLinkPath(ESTATE, 3)).toBe("/heir?v=7001&i=3");
    expect(readClaimLink("?v=x")).toEqual({});
    expect(readClaimLink("?estate=7001&item=3")).toEqual({});
  });
});
