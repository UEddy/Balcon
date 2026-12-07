import { describe, expect, it } from "vitest";
import {
  AccountAddress,
  BlockHash,
  CcdAmount,
  Energy,
  TransactionEventTag,
  TransactionHash,
  TransactionKindString,
  TransactionStatusEnum,
  TransactionSummaryType,
  type BlockItemStatus,
  type BlockItemSummary,
} from "@concordium/web-sdk";
import { BadgeVerifier, a2aMemo, answerStatus, cborText, publicStatus, type A2aDeps, type Registry } from "../src/a2a.js";
import type { EstateItem, EstateView } from "../src/contract.js";
import type { ActionEntry } from "../src/heirChat.js";
import { encodeHeader } from "../src/x402.js";
import { Store } from "../src/store.js";

const addr = (n: number) => AccountAddress.fromBuffer(new Uint8Array(32).fill(n).buffer);
const EXECUTOR = addr(1);
const WALLET = addr(2);
const STRANGER = addr(3);
const E = { index: 9300n, subindex: 0n };
const BADGE = "Mf22tDVkPKjbJDCFK4W73";
const FEE = 1_000_000n;
const HASH = "ab".repeat(32);
const NOW = Date.UTC(2026, 11, 7, 12);

function transfer(opts: { sender?: AccountAddress.Type; amount?: bigint; memo?: string } = {}): BlockItemStatus {
  const memo = opts.memo ?? Buffer.from(cborText(a2aMemo(BADGE, E))).toString("hex");
  const summary = {
    index: 0n,
    energyCost: Energy.create(501n),
    hash: TransactionHash.fromHexString(HASH),
    type: TransactionSummaryType.AccountTransaction,
    cost: 1000n,
    sender: opts.sender ?? WALLET,
    transactionType: TransactionKindString.TransferWithMemo,
    transfer: { tag: TransactionEventTag.Transferred, amount: CcdAmount.fromMicroCcd(opts.amount ?? FEE), to: EXECUTOR },
    memo: { tag: TransactionEventTag.TransferMemo, memo },
  } as unknown as BlockItemSummary;
  return { status: TransactionStatusEnum.Finalized, outcome: { blockHash: BlockHash.fromHexString("cd".repeat(32)), summary } } as BlockItemStatus;
}

function item(over: Partial<EstateItem>): EstateItem {
  return { id: 0, kind: "Ccd", amountMicroCcd: 5_000_000n, nomineeCommitment: new Uint8Array(32).fill(9), sealedHash: new Uint8Array(32), attestation: undefined, released: false, ...over };
}
const VIEW: EstateView = {
  owner: addr(5),
  executor: EXECUTOR,
  checkinIntervalMs: 180_000n,
  challengePeriodMs: 120_000n,
  lastCheckin: new Date(NOW - 600_000),
  status: { kind: "Challenge", since: new Date(NOW - 60_000) },
  items: [item({ id: 0 }), item({ id: 1, attestation: { heir: addr(7), proofAnchor: new Uint8Array(32), at: new Date(NOW) } }), item({ id: 2, released: true }), item({ id: 3 })],
  heartbeatKey: undefined,
  heartbeatNonce: 0n,
  heartbeatStreak: 0,
  maxHeartbeatStreak: 2,
};

function registry(over: { valid?: boolean; network?: string; wallet?: string | undefined } = {}): Registry & { calls: number } {
  const r = {
    calls: 0,
    async check() {
      r.calls += 1;
      return { badge_valid: over.valid ?? true };
    },
    async badge() {
      return { network: over.network ?? "testnet", status: "Active", owner_account: AccountAddress.toBase58(STRANGER), agent_wallet: "wallet" in over ? over.wallet : AccountAddress.toBase58(WALLET) };
    },
  };
  return r;
}

function deps(over: Partial<A2aDeps> & { status?: BlockItemStatus; reg?: Registry } = {}) {
  const store = new Store(":memory:");
  const actions: ActionEntry[] = [];
  const d: A2aDeps = {
    terms: { appOrigin: "https://balcon.example", executor: EXECUTOR, feeMicroCcd: FEE },
    verifier: new BadgeVerifier(over.reg ?? registry(), () => NOW),
    chain: { getBlockItemStatus: async () => over.status ?? transfer() },
    isBalconEstate: async () => true,
    readEstate: async () => VIEW,
    declined: (_e, id) => id === 3,
    usePayment: (tx, b, a, at) => store.useA2aPayment(tx, b, a, at),
    limit: () => true,
    logAction: (e) => actions.push(e),
    now: () => NOW,
    ...over,
  };
  return { d, store, actions };
}

/** The payment payload an agent sends back, built from the 402 it got. */
const pay = (required: { accepts: unknown[] }, txHash = HASH) => encodeHeader({ x402Version: 2, accepted: required.accepts[0], payload: { txHash } });

describe("agent to agent status", () => {
  it("asks for a badge, then answers 402 with terms bound to the badge's wallet and this estate", async () => {
    const { d } = deps();
    expect(await answerStatus(d, E, undefined, undefined)).toEqual({ status: 401, body: { error: "badge-required" } });
    const r = await answerStatus(d, E, BADGE, undefined);
    expect(r.status).toBe(402);
    if (r.status !== 402) return;
    expect(r.body.accepts[0]).toMatchObject({
      scheme: "exact-txhash",
      network: "ccd:4221332d34e1694168c2a0c0b3fd0f27",
      amount: "1000000",
      payTo: AccountAddress.toBase58(EXECUTOR),
      extra: { payFrom: AccountAddress.toBase58(WALLET), memo: `balcon-a2a:${BADGE}:9300.0` },
    });
  });

  it("refuses badges the registry does not verify, or that are not on testnet", async () => {
    for (const reg of [registry({ valid: false }), registry({ network: "mainnet" })]) {
      expect(await answerStatus(deps({ reg }).d, E, BADGE, undefined)).toEqual({ status: 403, body: { error: "badge-not-verified" } });
    }
    expect(await answerStatus(deps().d, E, "not a badge!", undefined)).toEqual({ status: 400, body: { error: "bad-badge" } });
    const down: Registry = { check: async () => Promise.reject(new Error("down")), badge: async () => ({}) };
    expect(await answerStatus(deps({ reg: down }).d, E, BADGE, undefined)).toEqual({ status: 502, body: { error: "registry-unavailable" } });
  });

  it("answers the public status once paid, with no amounts, accounts or commitments, and logs it", async () => {
    const { d, actions } = deps();
    const unpaid = await answerStatus(d, E, BADGE, undefined);
    const r = await answerStatus(d, E, BADGE, pay(unpaid.body as { accepts: unknown[] }));
    expect(r.status).toBe(200);
    if (r.status !== 200) return;
    expect(r.body).toEqual({
      estate: { index: "9300", subindex: "0" },
      claims: "open",
      claimsOpenSince: new Date(NOW - 60_000).toISOString(),
      valuables: [
        { id: 0, state: "open" },
        { id: 1, state: "claimed" },
        { id: 2, state: "released" },
        { id: 3, state: "declined" },
      ],
      paymentTx: HASH,
    });
    const text = JSON.stringify(r.body);
    expect(text).not.toContain(AccountAddress.toBase58(addr(7)));
    expect(text).not.toMatch(/5000000|amount|0909/);
    expect(actions.map((a) => a.action)).toEqual(["a2a-status"]);
  });

  it("counts each payment once", async () => {
    const { d } = deps();
    const unpaid = (await answerStatus(d, E, BADGE, undefined)).body as { accepts: unknown[] };
    expect((await answerStatus(d, E, BADGE, pay(unpaid))).status).toBe(200);
    expect(await answerStatus(d, E, BADGE, pay(unpaid))).toMatchObject({ status: 402, body: { error: "already-used" } });
  });

  it("refuses a payment from another account, of another amount, or with another memo", async () => {
    const cases: [BlockItemStatus, string][] = [
      [transfer({ sender: STRANGER }), "wrong-payer"],
      [transfer({ amount: FEE - 1n }), "wrong-amount"],
      [transfer({ memo: Buffer.from(cborText(a2aMemo(BADGE, { index: 1n, subindex: 0n }))).toString("hex") }), "wrong-memo"],
    ];
    for (const [status, error] of cases) {
      const { d } = deps({ status });
      const unpaid = (await answerStatus(d, E, BADGE, undefined)).body as { accepts: unknown[] };
      expect(await answerStatus(d, E, BADGE, pay(unpaid))).toMatchObject({ status: 402, body: { error } });
    }
  });

  it("refuses terms changed by the caller", async () => {
    const { d } = deps();
    const unpaid = (await answerStatus(d, E, BADGE, undefined)).body as { accepts: Record<string, unknown>[] };
    const cheap = { accepts: [{ ...unpaid.accepts[0], amount: "1" }] };
    expect(await answerStatus(d, E, BADGE, pay(cheap))).toMatchObject({ status: 402, body: { error: "requirements-mismatch" } });
  });

  it("answers 404 for an estate that is not Balcon's, before asking for a fee", async () => {
    expect(await answerStatus(deps({ isBalconEstate: async () => false }).d, E, BADGE, undefined)).toEqual({ status: 404, body: { error: "not-a-balcon-estate" } });
  });

  it("keeps a badge's verdict for a while", async () => {
    const reg = registry();
    const v = new BadgeVerifier(reg, () => NOW);
    await v.verify(BADGE);
    await v.verify(BADGE);
    expect(reg.calls).toBe(1);
    expect(await new BadgeVerifier(registry({ wallet: undefined }), () => NOW).verify(BADGE)).toEqual({ badge: BADGE, wallet: AccountAddress.toBase58(STRANGER) });
  });

  it("writes memos as CBOR text", () => {
    expect(Buffer.from(cborText("hi")).toString("hex")).toBe("626869");
    expect(cborText(a2aMemo(BADGE, E))[0]).toBe(0x78);
    expect(publicStatus(E, { ...VIEW, status: { kind: "Active" } }, () => false).valuables[0]!.state).toBe("waiting");
  });
});
