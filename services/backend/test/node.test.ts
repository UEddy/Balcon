import { describe, expect, it } from "vitest";
import {
  BlockHash,
  TransactionKindString,
  TransactionSummaryType,
  type BlockItemSummaryInBlock,
  type VerifiablePresentationV1,
} from "@concordium/web-sdk";
import { SerialQueue, assertSucceeded, summarisePresentation } from "../src/node.js";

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
});
