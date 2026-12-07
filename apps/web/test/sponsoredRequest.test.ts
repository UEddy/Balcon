/**
 * The exact sponsored request Balcon passes to the Concordium browser wallet,
 * checked against what the wallet's popup reads. The popup (SendSponsoredTransaction
 * in concordium-browser-wallet) receives stringify(Transaction.toJSON(tx)),
 * parses it, reads header.sponsor.account, maps payload.type, rebuilds the
 * payload with the transaction handler's fromJSON, and for an init contract
 * reads initName.value and maxContractExecutionEnergy.value without a check.
 */
import { describe, expect, it } from "vitest";
import {
  AccountAddress,
  AccountTransactionType,
  CcdAmount,
  ContractAddress,
  ContractName,
  Energy,
  EntrypointName,
  ModuleReference,
  Parameter,
  ReceiveName,
  SequenceNumber,
  TransactionExpiry,
  buildBasicAccountSigner,
  getAccountTransactionHandler,
  serializeInitContractParameters,
  type InitContractPayload,
  type UpdateContractPayload,
} from "@concordium/web-sdk";
import { Transaction } from "@concordium/web-sdk/transactions";
import { moduleSchemaFromBase64 } from "@concordium/wallet-connectors";
import { forWallet } from "../src/wallet/sponsoredRequest";
import { CONTRACT_NAME, SCHEMA_BASE64, initParameterHex, initParameterJson } from "../src/estate/contract";

const OWNER = AccountAddress.fromBuffer(new Uint8Array(32).fill(1).buffer);
const SPONSOR = AccountAddress.fromBuffer(new Uint8Array(32).fill(2).buffer);
const EXECUTOR = AccountAddress.toBase58(AccountAddress.fromBuffer(new Uint8Array(32).fill(3).buffer));
const SETTINGS = { executor: EXECUTOR, checkinIntervalMs: 180_000n, challengePeriodMs: 120_000n, maxHeartbeatStreak: 3, heartbeatKeyHex: "ab".repeat(32) };
const meta = { sender: OWNER, nonce: SequenceNumber.create(4n), expiry: TransactionExpiry.futureMinutes(5) };

/** As the backend builds it (services/backend/src/node.ts sponsorPlan), then as it travels over JSON to the browser. */
async function overTheWire(tx: { build(): unknown }) {
  const sponsored = await Transaction.sponsor(tx.build() as never, buildBasicAccountSigner("11".repeat(32)));
  const wire = JSON.parse(JSON.stringify(Transaction.toJSON(sponsored), (_k, v) => (typeof v === "bigint" ? (v <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : v.toString()) : v)));
  return Transaction.signableFromJSON(wire);
}
const initTx = () =>
  Transaction.initContract({ amount: CcdAmount.zero(), moduleRef: ModuleReference.fromHexString("cd".repeat(32)), initName: CONTRACT_NAME, param: Parameter.fromHexString(initParameterHex(SETTINGS)) }, Energy.create(30_000n))
    .addMetadata(meta)
    .addSponsor(SPONSOR);
const updateTx = () =>
  Transaction.updateContract(
    { amount: CcdAmount.fromMicroCcd(10_000_000n), address: ContractAddress.create(7001n, 0n), receiveName: ReceiveName.create(CONTRACT_NAME, EntrypointName.fromString("editItems")), message: Parameter.fromHexString("00") },
    Energy.create(40_000n),
  )
    .addMetadata(meta)
    .addSponsor(SPONSOR);

/** What the wallet's popup ends up holding: the message string, parsed, and the payload rebuilt by its handler. */
function asThePopupSees(tx: Transaction.Signable) {
  const message = JSON.stringify(Transaction.toJSON(tx), (_k, v) => (typeof v === "bigint" ? v.toString() : v));
  const parsed = JSON.parse(message) as { header: { sponsor?: { account?: unknown } }; payload: Record<string, unknown> & { type: string } };
  const type = parsed.payload.type === "initContract" ? AccountTransactionType.InitContract : AccountTransactionType.Update;
  const { type: _t, ...json } = parsed.payload;
  return { parsed, type, payload: getAccountTransactionHandler(type).fromJSON(json as never) as Record<string, { value?: unknown } | undefined> };
}

const signature = async (tx: Transaction.Signable) => JSON.stringify((await Transaction.signAndFinalize(tx, buildBasicAccountSigner("22".repeat(32))) as unknown as { signatures: unknown }).signatures);

describe("the sponsored request the wallet receives", () => {
  it("init contract: every field the popup reads is there, with the right type", async () => {
    const { parsed, type, payload } = asThePopupSees(forWallet(await overTheWire(initTx())));
    expect(typeof parsed.header.sponsor?.account).toBe("string");
    expect(parsed.payload.type).toBe("initContract");
    expect(type).toBe(AccountTransactionType.InitContract);
    const p = payload as unknown as InitContractPayload & { maxContractExecutionEnergy: Energy.Type };
    expect(typeof p.initName.value).toBe("string");
    expect(p.initName.value).toBe("balcon_estate");
    expect(typeof p.amount.microCcdAmount).toBe("bigint");
    expect(typeof p.maxContractExecutionEnergy.value).toBe("bigint");
    expect(p.maxContractExecutionEnergy.value).toBe(30_000n);
    expect(typeof ModuleReference.toHexString(p.moduleRef)).toBe("string");
  });

  it("init contract without the fix lacks the energy the popup reads (the black popup)", async () => {
    const { payload } = asThePopupSees(await overTheWire(initTx()));
    expect(payload["maxContractExecutionEnergy"]).toBeUndefined();
  });

  it("update contract: receiveName, address, amount and energy are there", async () => {
    const { parsed, payload } = asThePopupSees(forWallet(await overTheWire(updateTx())));
    expect(typeof parsed.header.sponsor?.account).toBe("string");
    const p = payload as unknown as UpdateContractPayload & { maxContractExecutionEnergy: Energy.Type };
    expect(typeof p.receiveName.value).toBe("string");
    expect(p.receiveName.value).toBe("balcon_estate.editItems");
    expect(typeof p.address.index).toBe("bigint");
    expect(typeof p.amount.microCcdAmount).toBe("bigint");
    expect(typeof p.maxContractExecutionEnergy.value).toBe("bigint");
  });

  it("does not change what is signed", async () => {
    for (const build of [initTx, updateTx]) {
      // Signing adds to the transaction's signatures, so each signature starts from a fresh copy.
      const plain = await signature(await overTheWire(build()));
      expect(await signature(forWallet(await overTheWire(build())))).toBe(plain);
      // And the wallet rebuilds the same transaction from the message it gets (its JSON keeps integers as numbers).
      const message = JSON.stringify(Transaction.toJSON(forWallet(await overTheWire(build()))), (_k, v) => (typeof v === "bigint" ? Number(v) : v));
      expect(await signature(Transaction.signableFromJSON(JSON.parse(message)))).toBe(plain);
    }
  });
});

describe("the owner-paid fallback", () => {
  it("sends parameters the wallet serializes to exactly the bytes Balcon would have sponsored", () => {
    const schema = moduleSchemaFromBase64(SCHEMA_BASE64);
    const bytes = serializeInitContractParameters(ContractName.fromString("balcon_estate"), initParameterJson(SETTINGS), new Uint8Array(schema.value).buffer, schema.version);
    expect(Buffer.from(bytes.buffer).toString("hex")).toBe(initParameterHex(SETTINGS));
  });
});
