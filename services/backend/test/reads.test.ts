import { describe, expect, it } from "vitest";
import { AccountAddress, BlockHash, ContractAddress, TransactionKindString, TransactionStatusEnum, TransactionSummaryType, type BlockItemStatus } from "@concordium/web-sdk";
import { estateJson, txJson } from "../src/reads.js";

const fin = (summary: unknown) => ({ getBlockItemStatus: async () => ({ status: TransactionStatusEnum.Finalized, outcome: { blockHash: BlockHash.fromHexString("00".repeat(32)), summary } }) as BlockItemStatus });
const H = "ab".repeat(32);

describe("reads", () => {
  it("reports pending, failed, and the new contract of a finalized init", async () => {
    expect(await txJson({ getBlockItemStatus: async () => ({ status: TransactionStatusEnum.Committed }) as BlockItemStatus }, H)).toEqual({ status: "pending" });
    expect(await txJson(fin({ type: TransactionSummaryType.AccountTransaction, transactionType: TransactionKindString.Failed, rejectReason: { tag: "RejectedInit" } }), H)).toEqual({ status: "finalized", success: false, rejectReason: "RejectedInit" });
    expect(await txJson(fin({ type: TransactionSummaryType.AccountTransaction, transactionType: TransactionKindString.InitContract, contractInitialized: { address: ContractAddress.create(7001n, 0n) } }), H)).toEqual({ status: "finalized", success: true, contract: { index: "7001", subindex: "0" }, sender: null, sponsor: null });
    expect(await txJson(fin({ type: TransactionSummaryType.AccountTransaction, transactionType: TransactionKindString.Update }), H)).toEqual({ status: "finalized", success: true, contract: null, sender: null, sponsor: null });
    expect(await txJson(fin(null), H)).toEqual({ status: "finalized", success: false, rejectReason: "unknown-outcome" });
  });

  it("shows who signed, who sponsored the fee, and what register_data registered", async () => {
    const owner = AccountAddress.fromBuffer(new Uint8Array(32).fill(1).buffer);
    const sponsor = AccountAddress.fromBuffer(new Uint8Array(32).fill(2).buffer);
    expect(await txJson(fin({ type: TransactionSummaryType.AccountTransaction, transactionType: TransactionKindString.Update, sender: owner, sponsor: { sponsor, cost: { microCcdAmount: 5n } } }), H)).toEqual({
      status: "finalized", success: true, contract: null, sender: AccountAddress.toBase58(owner), sponsor: AccountAddress.toBase58(sponsor),
    });
    expect(await txJson(fin({ type: TransactionSummaryType.AccountTransaction, transactionType: TransactionKindString.RegisterData, sender: sponsor, dataRegistered: { data: "cd".repeat(32) } }), H)).toEqual({
      status: "finalized", success: true, contract: null, sender: AccountAddress.toBase58(sponsor), sponsor: null, registeredData: "cd".repeat(32),
    });
  });

  it("serialises an estate view to plain JSON", () => {
    const a = AccountAddress.fromBuffer(new Uint8Array(32).fill(1).buffer);
    const j = estateJson({ index: 7001n, subindex: 0n }, {
      owner: a, executor: a, checkinIntervalMs: 60_000n, challengePeriodMs: 120_000n, lastCheckin: new Date(0),
      status: { kind: "Challenge", since: new Date(1000) },
      items: [{ id: 0, kind: "Ccd", amountMicroCcd: 5n, nomineeCommitment: new Uint8Array(32).fill(1), sealedHash: new Uint8Array(32), attestation: undefined, released: false }],
      heartbeatKey: undefined, heartbeatNonce: 0n, heartbeatStreak: 0, maxHeartbeatStreak: 3,
    });
    expect(JSON.parse(JSON.stringify(j))).toEqual(j);
    expect(j.status).toEqual({ kind: "Challenge", since: "1970-01-01T00:00:01.000Z" });
    expect(j.items[0]).toMatchObject({ amountMicroCcd: "5", nomineeCommitmentHex: "01".repeat(32), attestation: null });
  });
});
