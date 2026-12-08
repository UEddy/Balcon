/**
 * Parameters for the balcon_estate contract, built in the browser from the
 * contract's own schema (the copy CI checks against the contract build).
 */
import {
  AccountAddress,
  ContractName,
  EntrypointName,
  serializeInitContractParameters,
  serializeUpdateContractParameters,
} from "@concordium/web-sdk";
import schemaB64 from "../../../../services/backend/contract/balcon_estate.schema.b64?raw";

export const CONTRACT_NAME = ContractName.fromString("balcon_estate");

/** The module schema, base64, as the wallet takes it. */
export const SCHEMA_BASE64 = schemaB64.replace(/\s+/g, "");

function schema(): ArrayBuffer {
  const bin = atob(SCHEMA_BASE64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}
const SCHEMA = schema();

const toHex = (b: ArrayBuffer | Uint8Array) => Array.from(b instanceof Uint8Array ? b : new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");

export interface InitSettings {
  executor: string;
  checkinIntervalMs: bigint;
  challengePeriodMs: bigint;
  maxHeartbeatStreak: number;
  /** One-tap device key set at creation (32-byte hex), or null. */
  heartbeatKeyHex: string | null;
}

/** The init parameter as schema JSON (what the wallet serializes when the owner pays the fee). */
export function initParameterJson(s: InitSettings) {
  return {
    executor: AccountAddress.toBase58(AccountAddress.fromBase58(s.executor)),
    checkin_interval: `${s.checkinIntervalMs}ms`,
    challenge_period: `${s.challengePeriodMs}ms`,
    max_heartbeat_streak: s.maxHeartbeatStreak,
    heartbeat_key: s.heartbeatKeyHex === null ? { None: [] } : { Some: [s.heartbeatKeyHex] },
  };
}

export function initParameterHex(s: InitSettings): string {
  return toHex(serializeInitContractParameters(CONTRACT_NAME, initParameterJson(s), SCHEMA).buffer);
}

/** One new item for the map. Commitment and sealed hash are 32-byte hex. */
export interface NewItem {
  kind: "Ccd" | "OffChain";
  nomineeCommitmentHex: string;
  sealedHashHex: string;
  amountMicroCcd: bigint;
}

/** The whole map as one editItems call: every item is an Add op, in order. */
export function editItemsParameterHex(items: NewItem[]): string {
  const ops = items.map((i) => ({
    Add: {
      kind: { [i.kind]: [] },
      nominee_commitment: i.nomineeCommitmentHex,
      sealed_hash: i.sealedHashHex,
      amount: i.amountMicroCcd.toString(),
    },
  }));
  const p = serializeUpdateContractParameters(CONTRACT_NAME, EntrypointName.fromString("editItems"), ops, SCHEMA);
  return toHex(p.buffer);
}

/** withdraw(WithdrawParams { id, amount }): CCD back from one valuable to the owner. Owner only, while Active. */
export function withdrawParameterHex(itemId: number, amountMicroCcd: bigint): string {
  if (!Number.isInteger(itemId) || itemId < 0 || amountMicroCcd <= 0n) throw new Error("withdraw needs an item and a positive amount");
  const p = serializeUpdateContractParameters(CONTRACT_NAME, EntrypointName.fromString("withdraw"), { id: itemId, amount: amountMicroCcd.toString() }, SCHEMA);
  return toHex(p.buffer);
}

/**
 * setExecutors(ExecutorsParams { executor, backup_executor }): keeps or replaces
 * the executor and names (or, with null, removes) a backup executor who may take
 * over if the executor stops acting while claims are open. Owner only, while Active.
 */
export function setExecutorsParameterHex(executor: string, backupExecutor: string | null): string {
  const value = {
    executor: AccountAddress.toBase58(AccountAddress.fromBase58(executor)),
    backup_executor: backupExecutor === null ? { None: [] } : { Some: [AccountAddress.toBase58(AccountAddress.fromBase58(backupExecutor))] },
  };
  const p = serializeUpdateContractParameters(CONTRACT_NAME, EntrypointName.fromString("setExecutors"), value, SCHEMA);
  return toHex(p.buffer);
}

/** checkIn takes no parameter. */
export const CHECK_IN_PARAMETER_HEX = "";

/** The CCD the editItems call must carry: the sum of every item's amount. */
export const totalMicroCcd = (items: NewItem[]) => items.reduce((n, i) => n + i.amountMicroCcd, 0n);

/** setHeartbeatKey(Option<PublicKeyEd25519>): a 32-byte key as hex, or null to clear it. */
export function setHeartbeatKeyParameterHex(publicKeyHex: string | null): string {
  if (publicKeyHex !== null && !/^[0-9a-f]{64}$/.test(publicKeyHex)) throw new Error("heartbeat key must be 32 bytes of hex");
  const value = publicKeyHex === null ? { None: [] } : { Some: [publicKeyHex] };
  const p = serializeUpdateContractParameters(CONTRACT_NAME, EntrypointName.fromString("setHeartbeatKey"), value, SCHEMA);
  return toHex(p.buffer);
}
