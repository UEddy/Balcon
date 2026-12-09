import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AccountAddress, SequenceNumber, type ChainParameters, type ConcordiumGRPCClient } from "@concordium/web-sdk";
import { MemorySpendLedger, SpendCap, SpendCapReached, settleReservations, type TxOutcome } from "../src/spendCap.js";
import { SponsorNode } from "../src/node.js";
import { Store } from "../src/store.js";

const DAY = Date.UTC(2026, 11, 5, 12);

describe("sponsor daily spend cap", () => {
  it("reserves up to the cap, then refuses and logs, and resets the next UTC day", () => {
    let now = DAY;
    const logs: string[] = [];
    const cap = new SpendCap(new MemorySpendLedger(), 1_000n, (l) => logs.push(l), () => now);
    cap.reserve(600n, "checkIn");
    cap.reserve(400n, "checkIn");
    expect(() => cap.reserve(1n, "addItem")).toThrow(SpendCapReached);
    expect(logs).toEqual(["sponsor daily cap reached on 2026-12-05: refused addItem needing 1 microCCD; spent 1000 of 1000"]);
    now += 12 * 3_600_000;
    expect(() => cap.reserve(1_000n, "checkIn")).not.toThrow();
  });

  it("keeps the day's total in SQLite across restarts, and a refusal adds nothing", () => {
    const dir = mkdtempSync(join(tmpdir(), "balcon-cap-"));
    try {
      const path = join(dir, "db.sqlite");
      let store = new Store(path);
      expect(store.add("2026-12-05", 700n, 1_000n)).toEqual({ ok: true, spentMicroCcd: 700n });
      store.close();
      store = new Store(path);
      expect(store.add("2026-12-05", 400n, 1_000n)).toEqual({ ok: false, spentMicroCcd: 700n });
      expect(store.add("2026-12-05", 300n, 1_000n)).toEqual({ ok: true, spentMicroCcd: 1_000n });
      expect(store.add("2026-12-06", 1_000n, 1_000n)).toEqual({ ok: true, spentMicroCcd: 1_000n });
      store.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("does not sign a sponsored transaction once the cap is reached", async () => {
    const sponsorAddr = AccountAddress.fromBuffer(new Uint8Array(32).fill(2).buffer);
    let signed = 0;
    const signer = {
      getSignatureCount: () => 1n,
      sign: async () => {
        signed++;
        return { 0: { 0: "00".repeat(64) } };
      },
    };
    // 1 microCCD per energy: any transaction costs far more than the cap below.
    const params = { euroPerEnergy: { numerator: 1n, denominator: 1n }, microGTUPerEuro: { numerator: 1n, denominator: 1n } } as unknown as ChainParameters;
    const grpc = {
      getNextAccountNonce: async () => ({ nonce: SequenceNumber.create(1n) }),
      getBlockChainParameters: async () => params,
    } as unknown as ConcordiumGRPCClient;
    const logs: string[] = [];
    const node = new SponsorNode(grpc, { address: sponsorAddr, signer: signer as never }, "ab".repeat(32), new SpendCap(new MemorySpendLedger(), 1_000n, (l) => logs.push(l)));
    const owner = AccountAddress.fromBuffer(new Uint8Array(32).fill(1).buffer);
    await expect(
      node.sponsorPlan({ ok: true, kind: "update", estate: { index: 1n, subindex: 0n }, entrypoint: "checkIn", parameter: new Uint8Array(), amountMicroCcd: 0n, energy: 30_000n }, owner),
    ).rejects.toThrow(SpendCapReached);
    await expect(node.submitHeartbeat({ index: 1n, subindex: 0n }, 0n, 1n, new Uint8Array(64))).rejects.toThrow(SpendCapReached);
    expect(signed).toBe(0);
    expect(logs).toHaveLength(2);
    expect(logs[0]).toMatch(/refused checkIn needing 3\d{4} microCCD/);
  });

  describe("real fees replace reservations", () => {
    const D = "2026-12-05";
    const SPONSOR = "4rEDDR5GGbEbZu5x4PcW6ZYrHtK7rCB5mXLqRpaQeVHWHwQhSU";
    const OWNER = AccountAddress.toBase58(AccountAddress.fromBuffer(new Uint8Array(32).fill(1).buffer));
    const setup = (cap = 1_000n) => {
      let now = DAY;
      const ledger = new MemorySpendLedger();
      const spend = new SpendCap(ledger, cap, () => {}, () => now);
      const outcomes = new Map<string, TxOutcome>();
      let nonce = 5n;
      const settle = () =>
        settleReservations({
          cap: spend,
          ledger,
          outcome: async (h) => outcomes.get(h) ?? { state: "absent" },
          nextNonce: async () => nonce,
          sponsor: SPONSOR,
          log: () => {},
          now: () => now,
        });
      return { ledger, spend, outcomes, settle, tick: (ms: number) => (now += ms), setNonce: (n: bigint) => (nonce = n) };
    };

    it("counts a finalized transaction's real cost, so the cap is not used up by maximum fees", () => {
      const { ledger, spend } = setup();
      const a = spend.reserve(600n, "init");
      a.settle(40n);
      expect(ledger.spent(D)).toBe(40n);
      // The 560 returned can be reserved again; settling twice changes nothing.
      a.settle(1n);
      expect(() => spend.reserve(960n, "addItem")).not.toThrow();
      expect(ledger.spent(D)).toBe(1_000n);
    });

    it("settles a sponsored transaction the owner's wallet sent, from its finalized outcome", async () => {
      const t = setup();
      const r = t.spend.reserve(600n, "init", { sender: OWNER, nonce: 5n, sponsored: true });
      expect(t.spend.submitted(r.id, "ab".repeat(32))).toBe(true);
      t.outcomes.set("ab".repeat(32), { state: "pending" });
      expect(await t.settle()).toBe(0);
      expect(t.ledger.spent(D)).toBe(600n);
      t.outcomes.set("ab".repeat(32), { state: "finalized", sender: OWNER, sponsor: SPONSOR, costMicroCcd: 37n });
      expect(await t.settle()).toBe(1);
      expect(t.ledger.spent(D)).toBe(37n);
    });

    it("a rejected transaction still paid its fee, so it counts its real cost", async () => {
      const t = setup();
      const r = t.spend.reserve(600n, "checkIn", { sender: OWNER, nonce: 5n, sponsored: true });
      t.spend.submitted(r.id, "cd".repeat(32));
      t.outcomes.set("cd".repeat(32), { state: "finalized", sender: OWNER, sponsor: SPONSOR, costMicroCcd: 52n });
      await t.settle();
      expect(t.ledger.spent(D)).toBe(52n);
    });

    it("releases a transaction that never reached the chain once it has expired", async () => {
      const t = setup();
      t.spend.reserve(600n, "init", { sender: OWNER, nonce: 5n, sponsored: true });
      const sent = t.spend.reserve(300n, "checkIn", { sender: OWNER, nonce: 6n, sponsored: true });
      t.spend.submitted(sent.id, "ef".repeat(32));
      expect(await t.settle()).toBe(0);
      t.tick(7 * 60_000);
      // Nonce 5 unused: the first can never land. The second's hash is unknown to the node.
      expect(await t.settle()).toBe(2);
      expect(t.ledger.spent(D)).toBe(0n);
    });

    it("keeps the maximum counted when the outcome cannot be known or does not match", async () => {
      const t = setup();
      t.spend.reserve(600n, "init", { sender: OWNER, nonce: 5n, sponsored: true });
      const other = t.spend.reserve(300n, "checkIn", { sender: OWNER, nonce: 6n, sponsored: true });
      t.spend.submitted(other.id, "12".repeat(32));
      t.outcomes.set("12".repeat(32), { state: "finalized", sender: OWNER, costMicroCcd: 1n });
      t.setNonce(9n);
      t.tick(7 * 60_000);
      await t.settle();
      expect(t.ledger.spent(D)).toBe(900n);
      expect(t.ledger.openReservations()).toEqual([]);
    });

    it("a node that cannot report a transaction stops retrying once it has expired: the nonce settles it", async () => {
      const t = setup();
      const used = t.spend.reserve(600n, "checkIn", { sender: OWNER, nonce: 5n, sponsored: true });
      t.spend.submitted(used.id, "34".repeat(32));
      const unused = t.spend.reserve(300n, "checkIn", { sender: OWNER, nonce: 6n, sponsored: true });
      t.spend.submitted(unused.id, "56".repeat(32));
      const logs: string[] = [];
      const settle = () =>
        settleReservations({
          cap: t.spend,
          ledger: t.ledger,
          outcome: async () => {
            throw new Error("Internal error: transaction.");
          },
          nextNonce: async () => 6n,
          sponsor: SPONSOR,
          log: (l) => logs.push(l),
          now: () => DAY + elapsed,
        });
      let elapsed = 0;
      expect(await settle()).toBe(0);
      expect(logs).toHaveLength(2);
      elapsed = 7 * 60_000;
      // Nonce 5 was used, so its maximum fee stays counted; nonce 6 never was, so it is released.
      expect(await settle()).toBe(2);
      expect(t.ledger.spent(D)).toBe(600n);
      expect(t.ledger.openReservations()).toEqual([]);
      expect(logs).toHaveLength(2);
    });

    it("a sending failure releases its reservation, and the cap still stops spending", () => {
      const { ledger, spend } = setup();
      const a = spend.reserve(700n, "init");
      expect(() => spend.reserve(400n, "addItem")).toThrow(SpendCapReached);
      a.release();
      expect(ledger.spent(D)).toBe(0n);
      spend.reserve(1_000n, "init");
      expect(() => spend.reserve(1n, "checkIn")).toThrow(SpendCapReached);
    });

    it("a hash is counted for one reservation only", () => {
      const { spend } = setup();
      const a = spend.reserve(10n, "x");
      const b = spend.reserve(10n, "y");
      expect(spend.submitted(a.id, "ab".repeat(32))).toBe(true);
      expect(spend.submitted(b.id, "AB".repeat(32))).toBe(false);
      expect(spend.submitted(a.id, "cd".repeat(32))).toBe(false);
    });

    it("keeps reservations and their settlement in SQLite", () => {
      const store = new Store(":memory:");
      const spend = new SpendCap(store, 1_000n, () => {}, () => DAY);
      const a = spend.reserve(800n, "init", { sender: OWNER, nonce: 1n, sponsored: true });
      expect(store.openReservations()).toMatchObject([{ id: a.id, amountMicroCcd: 800n, sender: OWNER, nonce: 1n, sponsored: true }]);
      expect(store.setReservationTx(a.id, "ab".repeat(32))).toBe(true);
      a.settle(25n);
      expect(store.spent(D)).toBe(25n);
      expect(store.openReservations()).toEqual([]);
      const b = spend.reserve(975n, "init");
      expect(() => spend.reserve(1n, "x")).toThrow(SpendCapReached);
      b.release();
      expect(store.spent(D)).toBe(25n);
      expect(store.setReservationTx(b.id, "cd".repeat(32))).toBe(false);
    });

    it("an executor transaction counts what its finalized outcome says it cost", async () => {
      const ledger = new MemorySpendLedger();
      const spend = new SpendCap(ledger, 10_000_000n, () => {}, () => DAY);
      const exec = AccountAddress.fromBuffer(new Uint8Array(32).fill(4).buffer);
      const params = { euroPerEnergy: { numerator: 1n, denominator: 1n }, microGTUPerEuro: { numerator: 1n, denominator: 1n } } as unknown as ChainParameters;
      const grpc = {
        getNextAccountNonce: async () => ({ nonce: SequenceNumber.create(3n) }),
        getBlockChainParameters: async () => params,
        sendTransaction: async () => ({ buffer: new Uint8Array(32).fill(0xab) }),
        getBlockItemStatus: async () => ({ status: "finalized", outcome: { blockHash: {}, summary: { type: "accountTransaction", cost: 123n, sender: exec, transactionType: "transfer" } } }),
      } as unknown as ConcordiumGRPCClient;
      const { NodeChain } = await import("../src/node.js");
      const signer = { getSignatureCount: () => 1n, sign: async () => ({ 0: { 0: "00".repeat(64) } }) };
      const chain = new NodeChain(grpc, { address: exec, signer: signer as never }, (fee, what, tx) => spend.reserve(fee, what, tx));
      let max = 0n;
      await chain.transfer(addr5(), 1n, (fee) => ((max = fee), spend.reserve(fee, "top-up")), () => {});
      expect(max).toBeGreaterThan(123n);
      expect(ledger.spent(D)).toBe(123n);
    });
  });
});

function addr5() {
  return AccountAddress.fromBuffer(new Uint8Array(32).fill(5).buffer);
}

