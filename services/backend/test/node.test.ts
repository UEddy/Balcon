import { describe, expect, it } from "vitest";
import {
  BlockHash,
  TransactionKindString,
  TransactionSummaryType,
  type BlockItemSummaryInBlock,
  type VerifiablePresentationV1,
} from "@concordium/web-sdk";
import { TransactionHash, AccountAddress, CcdAmount, ContractAddress, ContractName, Energy, EntrypointName, Parameter, ReceiveName, SequenceNumber, TransactionExpiry, buildBasicAccountSigner } from "@concordium/web-sdk";
import { Payload, Transaction } from "@concordium/web-sdk/transactions";
import { SerialQueue, assertSucceeded, signableToWire, summarisePresentation, waitFinalized } from "../src/node.js";

const CRED = "8b".repeat(48);
const outcome = (summary: unknown) => ({ blockHash: BlockHash.fromHexString("00".repeat(32)), summary }) as BlockItemSummaryInBlock;

describe("node adapter", () => {
  it("accepts only a successful account transaction outcome", () => {
    expect(() => assertSucceeded(outcome({ type: TransactionSummaryType.AccountTransaction, transactionType: TransactionKindString.Update }), "x")).not.toThrow();
    expect(() => assertSucceeded(outcome({ type: TransactionSummaryType.AccountTransaction, transactionType: TransactionKindString.Failed, rejectReason: { tag: "RejectedReceive", rejectReason: -5 } }), "attestClaim")).toThrow(/attestClaim: rejected/);
    expect(() => assertSucceeded(outcome(null), "x")).toThrow(/unknown outcome/);
    expect(() => assertSucceeded(outcome({ type: TransactionSummaryType.UpdateTransaction }), "x")).toThrow(/not an account transaction/);
  });

  it("runs queued tasks one at a time, in order, and survives a failure", async () => {
    const q = new SerialQueue();
    const log: string[] = [];
    const task = (name: string, ms: number, fail = false) => () =>
      new Promise<string>((res, rej) => setTimeout(() => { log.push(name); fail ? rej(new Error(name)) : res(name); }, ms));
    const results = await Promise.allSettled([q.run(task("a", 30)), q.run(task("b", 1, true)), q.run(task("c", 1))]);
    expect(log).toEqual(["a", "b", "c"]);
    expect(results.map((r) => r.status)).toEqual(["fulfilled", "rejected", "fulfilled"]);
  });

  it("summarises a presentation: account credential id and revealed values only", () => {
    const p = {
      verifiableCredential: [
        {
          type: ["VerifiableCredential", "ConcordiumVerifiableCredentialV1", "ConcordiumAccountBasedCredential"],
          issuer: "did:ccd:testnet:idp:0",
          credentialSubject: {
            id: `did:ccd:testnet:cred:${CRED}`,
            statement: [
              { type: "AttributeValue", attributeTag: "idDocNo", attributeValue: "AB123456" },
              { type: "AttributeInRange", attributeTag: "dob", lower: "19000101", upper: "20080101" },
            ],
          },
        },
        {
          type: ["VerifiableCredential", "ConcordiumVerifiableCredentialV1", "ConcordiumIdBasedCredential"],
          issuer: "did:ccd:testnet:idp:0",
          credentialSubject: { id: "ab", statement: [{ type: "AttributeValue", attributeTag: "nationalIdNo", attributeValue: "N1" }] },
        },
      ],
    } as unknown as VerifiablePresentationV1.Type;
    expect(summarisePresentation(p)).toEqual([
      { kind: "account", credId: CRED, revealed: { idDocNo: "AB123456" } },
      { kind: "identity", revealed: { nationalIdNo: "N1" } },
    ]);
  });

  it("sends a sponsored transaction the browser can rebuild exactly with signableFromJSON", async () => {
    const owner = AccountAddress.fromBuffer(new Uint8Array(32).fill(1).buffer);
    const sponsor = AccountAddress.fromBuffer(new Uint8Array(32).fill(2).buffer);
    const tx = Transaction.updateContract(
      { amount: CcdAmount.fromMicroCcd(5n), address: ContractAddress.create(7001n, 0n), receiveName: ReceiveName.create(ContractName.fromString("balcon_estate"), EntrypointName.fromString("checkIn")), message: Parameter.empty() },
      Energy.create(30_000n),
    ).addMetadata({ sender: owner, nonce: SequenceNumber.create(3n), expiry: TransactionExpiry.futureMinutes(5) }).addSponsor(sponsor).build();
    const signed = await Transaction.sponsor<Payload.Type>(tx, buildBasicAccountSigner("11".repeat(32)));
    const rebuilt = Transaction.signableFromJSON(JSON.parse(JSON.stringify(signableToWire(Transaction.toJSON(signed)))));
    const canon = (t: unknown) => JSON.stringify(t, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
    expect(canon(Transaction.toJSON(rebuilt))).toBe(canon(Transaction.toJSON(signed)));
  });
});

describe("waitFinalized", () => {
  const hash = TransactionHash.fromHexString("ab".repeat(32));
  const outcome = { blockHash: BlockHash.fromHexString("cd".repeat(32)) } as unknown as BlockItemSummaryInBlock;

  it("asks for the status until the transaction finalizes, however long that takes within the timeout", async () => {
    let t = 0;
    let calls = 0;
    const grpc = {
      getBlockItemStatus: async () => {
        calls += 1;
        if (calls === 1) throw Object.assign(new Error("not found"), { code: 5 });
        return (calls < 12 ? { status: "committed" } : { status: "finalized", outcome }) as never;
      },
    };
    // Twelve polls two seconds apart: 22 seconds, past the 15-second call deadline that broke the stream.
    await expect(waitFinalized(grpc, hash, 120_000, 2_000, async (ms) => void (t += ms), () => t)).resolves.toBe(outcome);
    expect(t).toBe(22_000);
  });

  it("gives up after the timeout, and passes on any other node error at once", async () => {
    let t = 0;
    const pending = { getBlockItemStatus: async () => ({ status: "committed" }) as never };
    await expect(waitFinalized(pending, hash, 10_000, 2_000, async (ms) => void (t += ms), () => t)).rejects.toThrow(/not finalized after 10s/);
    const broken = { getBlockItemStatus: async () => Promise.reject(new Error("Internal error")) };
    await expect(waitFinalized(broken, hash, 10_000, 2_000, async () => {}, () => 0)).rejects.toThrow(/Internal error/);
  });
});
