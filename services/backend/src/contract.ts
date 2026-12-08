/**
 * Encoding for the balcon_estate contract, driven by the contract's own schema
 * (contract/balcon_estate.schema.b64, checked against a fresh build in CI).
 * Estates created from the first module (ff5c8383...) answer `view` without
 * the backup executor; their views are read with that module's schema
 * (contract/balcon_estate.v1.schema.b64). Every parameter Balcon sends is the
 * same in both modules.
 */
import { readFileSync } from "node:fs";
import {
  AccountAddress,
  ContractName,
  EntrypointName,
  deserializeReceiveReturnValue,
  serializeUpdateContractParameters,
  type Parameter,
} from "@concordium/web-sdk";

export const CONTRACT_NAME = ContractName.fromString("balcon_estate");

function schemaOf(b64: string): ArrayBuffer {
  const b = Buffer.from(b64.trim(), "base64");
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}
const SCHEMA = schemaOf(readFileSync(new URL("../contract/balcon_estate.schema.b64", import.meta.url), "utf8"));
const SCHEMA_V1 = schemaOf(readFileSync(new URL("../contract/balcon_estate.v1.schema.b64", import.meta.url), "utf8"));

const toHex = (u: Uint8Array) => Buffer.from(u).toString("hex");
const fromHex = (h: string) => new Uint8Array(Buffer.from(h, "hex"));

export function attestClaimParameter(id: number, heir: AccountAddress.Type, proofAnchor: Uint8Array): Parameter.Type {
  if (proofAnchor.length !== 32) throw new Error("proof anchor must be 32 bytes");
  return serializeUpdateContractParameters(
    CONTRACT_NAME,
    EntrypointName.fromString("attestClaim"),
    { id, heir: AccountAddress.toBase58(heir), proof_anchor: toHex(proofAnchor) },
    SCHEMA,
  );
}

export function heartbeatParameter(nonce: bigint, expiryMs: bigint, signature: Uint8Array): Parameter.Type {
  if (signature.length !== 64) throw new Error("signature must be 64 bytes");
  return serializeUpdateContractParameters(
    CONTRACT_NAME,
    EntrypointName.fromString("heartbeatCheckIn"),
    { nonce: Number(nonce), expiry: new Date(Number(expiryMs)).toISOString(), signature: toHex(signature) },
    SCHEMA,
  );
}

export function releaseParameter(id: number): Parameter.Type {
  return serializeUpdateContractParameters(CONTRACT_NAME, EntrypointName.fromString("release"), id, SCHEMA);
}

export type EstateStatus = { kind: "Active" } | { kind: "Challenge"; since: Date } | { kind: "Settled" };

export interface EstateItem {
  id: number;
  kind: "Ccd" | "OffChain";
  amountMicroCcd: bigint;
  nomineeCommitment: Uint8Array;
  sealedHash: Uint8Array;
  attestation: { heir: AccountAddress.Type; proofAnchor: Uint8Array; at: Date } | undefined;
  released: boolean;
}

export interface EstateView {
  owner: AccountAddress.Type;
  executor: AccountAddress.Type;
  checkinIntervalMs: bigint;
  challengePeriodMs: bigint;
  lastCheckin: Date;
  status: EstateStatus;
  items: EstateItem[];
  heartbeatKey: Uint8Array | undefined;
  heartbeatNonce: bigint;
  heartbeatStreak: number;
  maxHeartbeatStreak: number;
  /** Who may take over if the executor stops acting while claims are open: null if none is named, absent on estates of the first module, which cannot name one. */
  backupExecutor?: AccountAddress.Type | null;
  /** The executor's last sign of life while claims are open. Absent on estates of the first module. */
  executorSeen?: Date;
}

const tag = (e: Record<string, unknown>): string => {
  const keys = Object.keys(e);
  if (keys.length !== 1) throw new Error("malformed enum");
  return keys[0]!;
};

/** Durations come back from the schema as strings like "1d 2h 3m 4s 5ms". */
export function parseDurationMs(s: string): bigint {
  const units: Record<string, bigint> = { d: 86_400_000n, h: 3_600_000n, m: 60_000n, s: 1000n, ms: 1n };
  let total = 0n;
  for (const part of s.trim().split(/\s+/)) {
    const m = /^(\d+)(ms|d|h|m|s)$/.exec(part);
    if (!m) throw new Error(`malformed duration: ${s}`);
    total += BigInt(m[1]!) * units[m[2]!]!;
  }
  return total;
}

/** Decodes the return value of `view`. */
export function decodeView(returnValue: Uint8Array): EstateView {
  const buf = returnValue.buffer.slice(returnValue.byteOffset, returnValue.byteOffset + returnValue.byteLength) as ArrayBuffer;
  // The schema decoder returns plain JSON; shapes are checked by tests/contract.test.ts.
  let v;
  try {
    v = deserializeReceiveReturnValue(buf, SCHEMA, CONTRACT_NAME, EntrypointName.fromString("view"));
  } catch {
    v = deserializeReceiveReturnValue(buf, SCHEMA_V1, CONTRACT_NAME, EntrypointName.fromString("view"));
  }
  const statusTag = tag(v.status);
  const status: EstateStatus =
    statusTag === "Challenge"
      ? { kind: "Challenge", since: new Date(v.status.Challenge.since) }
      : statusTag === "Active"
        ? { kind: "Active" }
        : { kind: "Settled" };
  const items: EstateItem[] = (v.items as [bigint | number, any][]).map(([rawId, it]) => {
    const id = Number(rawId);
    const att = tag(it.attestation) === "Some" ? it.attestation.Some[0] : undefined;
    return {
      id,
      kind: tag(it.kind) as "Ccd" | "OffChain",
      amountMicroCcd: BigInt(it.amount),
      nomineeCommitment: fromHex(it.nominee_commitment),
      sealedHash: fromHex(it.sealed_hash),
      attestation: att
        ? { heir: AccountAddress.fromBase58(att.heir), proofAnchor: fromHex(att.proof_anchor), at: new Date(att.at) }
        : undefined,
      released: it.released === true,
    };
  });
  return {
    owner: AccountAddress.fromBase58(v.owner),
    executor: AccountAddress.fromBase58(v.executor),
    checkinIntervalMs: parseDurationMs(v.checkin_interval),
    challengePeriodMs: parseDurationMs(v.challenge_period),
    lastCheckin: new Date(v.last_checkin),
    status,
    items,
    heartbeatKey: tag(v.heartbeat_key) === "Some" ? fromHex(v.heartbeat_key.Some[0]) : undefined,
    heartbeatNonce: BigInt(v.heartbeat_nonce),
    heartbeatStreak: Number(v.heartbeat_streak),
    maxHeartbeatStreak: Number(v.max_heartbeat_streak),
    ...(v.backup_executor === undefined ? {} : { backupExecutor: tag(v.backup_executor) === "Some" ? AccountAddress.fromBase58(v.backup_executor.Some[0]) : null }),
    ...(v.executor_seen === undefined ? {} : { executorSeen: new Date(v.executor_seen) }),
  };
}
