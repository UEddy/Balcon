import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { AccountAddress, CcdAmount, ContractAddress, ContractName, Energy, EntrypointName, Parameter, ReceiveName, SequenceNumber, TransactionExpiry } from "@concordium/web-sdk";
import { Transaction } from "@concordium/web-sdk/transactions";
import type { Api, ApiResponse } from "../src/estate/api";
import { FlowError, checkIn, createEstate, createWithDeviceKey, passkeyMemo, payYear, registerPasskey, saveMap, waitForTx, type BrowserWebAuthn, type FlowWallet } from "../src/estate/flows";
import { keyId, pendingKeyId, publicKeyHex, type KeyStore } from "../src/heartbeat/deviceKey";
import { passkeyMemo as backendPasskeyMemo } from "../../../services/backend/src/auth";

const EXECUTOR = AccountAddress.toBase58(AccountAddress.fromBuffer(new Uint8Array(32).fill(1).buffer));
const OWNER = AccountAddress.toBase58(AccountAddress.fromBuffer(new Uint8Array(32).fill(2).buffer));
const CONFIG = { network: "testnet", executor: EXECUTOR, moduleRef: "ab".repeat(32), setupFeeMicroCcd: "1000000000", yearlyFeeMicroCcd: "500000000" };
const ESTATE = { index: "7001", subindex: "0" };
const W = { sleep: async () => {}, tries: 5, intervalMs: 0 };
const ACCEPTS = {
  scheme: "exact-txhash",
  network: "ccd:4221332d34e1694168c2a0c0b3fd0f27",
  asset: "CCD",
  amount: "1500000000",
  payTo: EXECUTOR,
  maxTimeoutSeconds: 600,
  extra: { setupFeeMicroCcd: "1000000000", yearlyFeeMicroCcd: "500000000", includesSetupFee: true, covers: {} },
};
const NEW_OWNER = { paidUntil: null, active: false, renewOpen: true, includesSetupFee: true, dueMicroCcd: "1500000000", setupFeeMicroCcd: "1000000000", yearlyFeeMicroCcd: "500000000" };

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

function fakeWallet(memo = false): FlowWallet & { log: string[] } {
  const log: string[] = [];
  return {
    log,
    account: () => OWNER,
    canSendMemo: () => memo,
    sendTransferWithMemo: async (to, amount, m) => (log.push(`transfer ${to} ${amount} memo ${Buffer.from(m).toString("hex")}`), "33".repeat(32)),
    sendSponsored: async () => (log.push("sponsored"), "11".repeat(32)),
    sendTransfer: async (to, amount) => (log.push(`transfer ${to} ${amount}`), "22".repeat(32)),
    signMessage: async (m) => (log.push(`sign ${m}`), { 0: { 0: "aa".repeat(64) } }),
  };
}

describe("owner flows", () => {
  const YEAR_PATH = `/api/owners/${OWNER}/year`;

  it("pays the year over x402 and retries with PAYMENT-SIGNATURE until finalized", async () => {
    let attempts = 0;
    const { api, calls } = fakeApi((_m, path, _b, headers) => {
      if (path === "/api/config") return res(200, CONFIG);
      if (_m === "GET") return res(200, NEW_OWNER);
      expect(path).toBe(YEAR_PATH);
      if (!headers["PAYMENT-SIGNATURE"]) return res(402, { x402Version: 2, accepts: [ACCEPTS], error: "payment-required" });
      return ++attempts < 3 ? res(402, { error: "not-finalized" }) : res(200, { paidUntil: "2027-12-06T00:00:00.000Z", txHash: "22".repeat(32) });
    });
    const wallet = fakeWallet();
    expect(await payYear(api, wallet, undefined, W)).toEqual({ paidUntil: "2027-12-06T00:00:00.000Z", txHash: "22".repeat(32), passkey: "not-asked" });
    expect(wallet.log).toEqual([`transfer ${EXECUTOR} 1500000000`]);
    const paid = calls.filter((c) => c.headers["PAYMENT-SIGNATURE"]);
    expect(paid).toHaveLength(3);
    expect(JSON.parse(atob(paid[0]!.headers["PAYMENT-SIGNATURE"]!))).toEqual({ x402Version: 2, accepted: ACCEPTS, payload: { txHash: "22".repeat(32) } });
  });

  it("with the browser wallet, creates the passkey first and links it with the transfer's memo", async () => {
    const order: string[] = [];
    const webauthn: BrowserWebAuthn = {
      startRegistration: async (o) => (order.push(`passkey ${o.optionsJSON.challenge}`), { id: "pk", rawId: "pk", type: "public-key", response: {} } as never),
      startAuthentication: async () => { throw new Error("unused"); },
    };
    const { api, calls } = fakeApi((m, path, _b, headers) => {
      if (path === "/api/config") return res(200, CONFIG);
      if (m === "GET") return res(200, NEW_OWNER);
      if (path === "/api/auth/register/options") return res(200, { options: { challenge: "chal-1" }, walletMessage: "unused" });
      if (!headers["PAYMENT-SIGNATURE"]) return res(402, { accepts: [ACCEPTS] });
      return res(200, { paidUntil: "2027-12-06T00:00:00.000Z", txHash: "33".repeat(32), passkey: "linked", account: OWNER });
    });
    const wallet = fakeWallet(true);
    const r = await payYear(api, wallet, webauthn, W);
    expect(r.passkey).toBe("linked");
    const memoHex = Buffer.from(await passkeyMemo("chal-1")).toString("hex");
    expect(order).toEqual(["passkey chal-1"]);
    expect(wallet.log).toEqual([`transfer ${EXECUTOR} 1500000000 memo ${memoHex}`]);
    expect(calls.find((c) => c.headers["PAYMENT-SIGNATURE"])!.body).toEqual({ passkey: { id: "pk", rawId: "pk", type: "public-key", response: {} } });
    // No wallet message signature on this path.
    expect(wallet.log.some((l) => l.startsWith("sign"))).toBe(false);
  });

  it("builds the same memo bytes as the backend", async () => {
    for (const c of ["chal-1", "x".repeat(43), "AbC_-09"]) {
      expect(Buffer.from(await passkeyMemo(c)).toString("hex")).toBe(Buffer.from(backendPasskeyMemo(c)).toString("hex"));
    }
  });

  it("with a mobile wallet, sends a plain transfer and asks for no passkey", async () => {
    let asked = false;
    const webauthn: BrowserWebAuthn = { startRegistration: async () => ((asked = true), {} as never), startAuthentication: async () => ({}) as never };
    const { api } = fakeApi((_m, path, _b, h) => (path === "/api/config" ? res(200, CONFIG) : path === YEAR_PATH && !h["PAYMENT-SIGNATURE"] && _m === "GET" ? res(200, NEW_OWNER) : h["PAYMENT-SIGNATURE"] ? res(200, { paidUntil: "p", txHash: "22".repeat(32) }) : res(402, { accepts: [ACCEPTS] })));
    const wallet = fakeWallet(false);
    expect((await payYear(api, wallet, webauthn, W)).passkey).toBe("not-asked");
    expect(asked).toBe(false);
    expect(wallet.log).toEqual([`transfer ${EXECUTOR} 1500000000`]);
  });

  it("never pays requirements that differ from the published executor or fee", async () => {
    for (const bad of [
      { payTo: OWNER },
      { amount: "500000000" },
      { scheme: "exact" },
      { network: "ccd:9dd9ca4d19e9393877d2c44b70f89acb" },
      { extra: { ...ACCEPTS.extra, includesSetupFee: false } },
      { extra: { ...ACCEPTS.extra, setupFeeMicroCcd: "1" } },
    ]) {
      const { api } = fakeApi((m, path) => (path === "/api/config" ? res(200, CONFIG) : m === "GET" ? res(200, NEW_OWNER) : res(402, { accepts: [{ ...ACCEPTS, ...bad }] })));
      const wallet = fakeWallet(true);
      await expect(payYear(api, wallet, undefined, W)).rejects.toThrow("unexpected-payment-requirements");
      expect(wallet.log).toEqual([]);
    }
  });

  it("renews with the yearly fee only", async () => {
    const paidBefore = { ...NEW_OWNER, paidUntil: "2027-12-06T00:00:00.000Z", active: true, includesSetupFee: false, dueMicroCcd: "500000000" };
    const renewal = { ...ACCEPTS, amount: "500000000", extra: { ...ACCEPTS.extra, includesSetupFee: false } };
    const { api } = fakeApi((m, path, _b, h) => (path === "/api/config" ? res(200, CONFIG) : m === "GET" ? res(200, paidBefore) : h["PAYMENT-SIGNATURE"] ? res(200, { paidUntil: "2028-12-06T00:00:00.000Z", txHash: "22".repeat(32) }) : res(402, { accepts: [renewal] })));
    const wallet = fakeWallet(true);
    expect((await payYear(api, wallet, undefined, W)).paidUntil).toBe("2028-12-06T00:00:00.000Z");
    expect(wallet.log).toEqual([`transfer ${EXECUTOR} 500000000`]);
  });

  it("stops on a refused payment instead of retrying", async () => {
    const { api } = fakeApi((m, path, _b, h) => (path === "/api/config" ? res(200, CONFIG) : m === "GET" ? res(200, NEW_OWNER) : h["PAYMENT-SIGNATURE"] ? res(402, { error: "wrong-payer" }) : res(402, { accepts: [ACCEPTS] })));
    await expect(payYear(api, fakeWallet(), undefined, W)).rejects.toThrow("payment-refused: wrong-payer");
  });

  it("creates with this device's key in the same signature and files the key under the new contract", async () => {
    const map = new Map<string, CryptoKeyPair>();
    const store: KeyStore = { get: async (id) => map.get(id), put: async (id, p) => void map.set(id, p), delete: async (id) => void map.delete(id) };
    const { api, calls } = fakeApi((_m, path) => {
      if (path === "/api/config") return res(200, CONFIG);
      if (path === "/api/sponsor") return res(200, { transaction: signable() });
      return res(200, { status: "finalized", success: true, contract: ESTATE });
    });
    const r = await createWithDeviceKey(api, fakeWallet(), { checkinIntervalMs: 60_000n, challengePeriodMs: 120_000n, maxHeartbeatStreak: 3 }, { store, supported: true }, W);
    expect(r).toMatchObject({ estate: ESTATE, oneTap: true });
    const pair = map.get(keyId("testnet", ESTATE))!;
    expect(map.has(pendingKeyId("testnet", OWNER))).toBe(false);
    const param = (calls.find((c) => c.path === "/api/sponsor")!.body as { parameterHex: string }).parameterHex;
    expect(param.endsWith("01" + (await publicKeyHex(pair)))).toBe(true);

    const none = await createWithDeviceKey(api, fakeWallet(), { checkinIntervalMs: 60_000n, challengePeriodMs: 120_000n, maxHeartbeatStreak: 3 }, { store: new Map() as never, supported: false }, W);
    expect(none.oneTap).toBe(false);
    expect((calls.filter((c) => c.path === "/api/sponsor")[1]!.body as { parameterHex: string }).parameterHex.endsWith("00")).toBe(true);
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

  it("takes CCD back with one sponsored withdraw: the item id as u32 and the amount as u64, little-endian, no CCD sent", async () => {
    const { withdraw } = await import("../src/estate/flows");
    const { withdrawParameterHex } = await import("../src/estate/contract");
    expect(withdrawParameterHex(1, 10_000_000n)).toBe("01000000" + "8096980000000000");
    expect(() => withdrawParameterHex(0, 0n)).toThrow();
    const { api, calls } = fakeApi((_m, path) => (path === "/api/sponsor" ? res(200, { transaction: signable() }) : res(200, { status: "finalized", success: true, contract: null })));
    const wallet = fakeWallet();
    await withdraw(api, wallet, ESTATE, 1, 10_000_000n, W);
    const body = calls.filter((c) => c.path === "/api/sponsor").at(-1)!.body as Record<string, unknown>;
    expect(body).toMatchObject({ kind: "update", entrypoint: "withdraw", parameterHex: "01000000" + "8096980000000000", estate: ESTATE });
    expect(body.amountMicroCcd ?? "0").toBe("0");
    expect(wallet.log).toEqual(["sponsored"]);
  });

  it("names or removes a backup executor with one sponsored setExecutors, keeping Balcon as the executor", async () => {
    const { setBackupExecutor } = await import("../src/estate/flows");
    const { setExecutorsParameterHex } = await import("../src/estate/contract");
    const BACKUP = AccountAddress.toBase58(AccountAddress.fromBuffer(new Uint8Array(32).fill(6).buffer));
    // ExecutorsParams: the executor's 32 bytes, then Option<AccountAddress>.
    expect(setExecutorsParameterHex(EXECUTOR, BACKUP)).toBe("01".repeat(32) + "01" + "06".repeat(32));
    expect(setExecutorsParameterHex(EXECUTOR, null)).toBe("01".repeat(32) + "00");
    expect(() => setExecutorsParameterHex(EXECUTOR, "not-an-account")).toThrow();
    const { api, calls } = fakeApi((_m, path) => (path === "/api/sponsor" ? res(200, { transaction: signable() }) : res(200, { status: "finalized", success: true, contract: null })));
    const wallet = fakeWallet();
    await setBackupExecutor(api, wallet, ESTATE, EXECUTOR, BACKUP, W);
    const body = calls.filter((c) => c.path === "/api/sponsor").at(-1)!.body as Record<string, unknown>;
    expect(body).toMatchObject({ kind: "update", entrypoint: "setExecutors", parameterHex: "01".repeat(32) + "01" + "06".repeat(32), estate: ESTATE });
    expect(wallet.log).toEqual(["sponsored"]);
    const { backupProblem } = await import("../src/owner/IfBalconStops");
    expect(backupProblem(BACKUP, OWNER, EXECUTOR)).toBeUndefined();
    expect(backupProblem(OWNER, OWNER, EXECUTOR)).toMatch(/someone other than you/);
    expect(backupProblem(EXECUTOR, OWNER, EXECUTOR)).toMatch(/someone other than you/);
    expect(backupProblem("3abc", OWNER, EXECUTOR)).toMatch(/not a Concordium account/);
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
    expect(readClaimLink("?v=7001&i=3&d=1")).toEqual({ estate: ESTATE, itemId: 3, decline: true });
  });

  it("declines with the same ID proof, under its own request, and records the owner's fallback choice", async () => {
    const { declineItem, setFallback } = await import("../src/estate/flows");
    const { api, calls } = fakeApi((_m, path) =>
      path === "/api/declines/start"
        ? res(200, { claimId: "d-1", request: { r: 2 } })
        : path === "/api/declines/complete"
          ? res(200, { declined: true, requestAnchorTx: "a", auditAnchorTx: "b", declineTx: "c", fallback: "charity", attestTx: "d" })
          : res(200, { recordHash: "11" }),
    );
    const r = await declineItem(api, { connectionId: () => "topic", requestPresentationV1: async (req) => ({ answer: req }) }, ESTATE, 2, () => {});
    expect(r.fallback).toBe("charity");
    expect(calls.map((c) => c.path)).toEqual(["/api/declines/start", "/api/declines/complete"]);
    expect(await setFallback(api, ESTATE, "ab".repeat(32), { kind: "backup", commitmentHex: "cd".repeat(32) })).toEqual({ recordHash: "11" });
    expect(calls.at(-1)).toMatchObject({ path: "/api/estates/7001/0/fallbacks", body: { itemCommitmentHex: "ab".repeat(32), choice: { kind: "backup", commitmentHex: "cd".repeat(32) } } });
  });

  it("checks an heir is ready with the same ID proof, under its own request, and names the account that would be paid", async () => {
    const { readyCheck } = await import("../src/estate/flows");
    const { api, calls } = fakeApi((_m, path) =>
      path === "/api/ready/start" ? res(200, { claimId: "r-1", request: { r: 3 } }) : res(200, { ready: true, account: "3eSm", requestAnchorTx: "a" }),
    );
    const steps: string[] = [];
    const r = await readyCheck(api, { connectionId: () => "topic", requestPresentationV1: async (req) => ({ answer: req }) }, ESTATE, 1, (s) => steps.push(s));
    expect(r).toEqual({ ready: true, account: "3eSm", requestAnchorTx: "a" });
    expect(calls.map((c) => c.path)).toEqual(["/api/ready/start", "/api/ready/complete"]);
    expect(calls[1]).toMatchObject({ body: { claimId: "r-1", presentation: { answer: { r: 3 } } } });
    expect(steps).toEqual(["anchoring", "waiting-for-app", "checking"]);
  });

  it("reopens a claimed valuable from another browser with a fresh proof", async () => {
    const { reopenItem } = await import("../src/estate/flows");
    const { api, calls } = fakeApi((_m, path) =>
      path === "/api/reopen/start" ? res(200, { claimId: "o-1", request: { r: 4 } }) : res(200, { reopened: true, account: "3eSm", accessToken: "ab".repeat(32), requestAnchorTx: "a" }),
    );
    const r = await reopenItem(api, { connectionId: () => "topic", requestPresentationV1: async (req) => ({ answer: req }) }, ESTATE, 1, () => {});
    expect(r.accessToken).toBe("ab".repeat(32));
    expect(calls.map((c) => c.path)).toEqual(["/api/reopen/start", "/api/reopen/complete"]);
    expect(calls[1]).toMatchObject({ body: { claimId: "o-1", presentation: { answer: { r: 4 } } } });
  });
});
