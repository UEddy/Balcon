import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AccountAddress, SequenceNumber, type ChainParameters, type ConcordiumGRPCClient } from "@concordium/web-sdk";
import { MemorySpendLedger, SpendCap, SpendCapReached } from "../src/spendCap.js";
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
});
