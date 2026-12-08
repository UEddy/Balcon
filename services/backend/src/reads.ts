/**
 * Read-only views for the web app, so the browser only ever talks to its own
 * origin: public settings, an estate's on-chain state, and a transaction's
 * outcome. Everything returned here is already public on-chain.
 */
import {
  AccountAddress,
  TransactionHash,
  TransactionKindString,
  TransactionStatusEnum,
  TransactionSummaryType,
  type BlockItemStatus,
} from "@concordium/web-sdk";
import type { EstateRef } from "./claims.js";
import type { EstateView } from "./contract.js";

const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");

export interface EstateJson {
  estate: { index: string; subindex: string };
  owner: string;
  executor: string;
  checkinIntervalMs: string;
  challengePeriodMs: string;
  lastCheckin: string;
  status: { kind: "Active" | "Settled" } | { kind: "Challenge"; since: string };
  items: {
    id: number;
    kind: "Ccd" | "OffChain";
    amountMicroCcd: string;
    nomineeCommitmentHex: string;
    sealedHashHex: string;
    attestation: { heir: string; proofAnchorHex: string; at: string } | null;
    released: boolean;
    /** The heir declined; the valuable goes to the owner's fallback. */
    declined: boolean;
  }[];
  heartbeatKeyHex: string | null;
  heartbeatNonce: string;
  heartbeatStreak: number;
  maxHeartbeatStreak: number;
  /** The backup executor, who may take over if the executor stops acting while claims are open; null if none is named. Absent for estates of the first module, which cannot name one. */
  backup?: string | null;
}

export function estateJson(estate: EstateRef, v: EstateView, declined: (itemId: number) => boolean = () => false): EstateJson {
  return {
    estate: { index: estate.index.toString(), subindex: estate.subindex.toString() },
    owner: AccountAddress.toBase58(v.owner),
    executor: AccountAddress.toBase58(v.executor),
    checkinIntervalMs: v.checkinIntervalMs.toString(),
    challengePeriodMs: v.challengePeriodMs.toString(),
    lastCheckin: v.lastCheckin.toISOString(),
    status: v.status.kind === "Challenge" ? { kind: "Challenge", since: v.status.since.toISOString() } : { kind: v.status.kind },
    items: v.items.map((i) => ({
      id: i.id,
      kind: i.kind,
      amountMicroCcd: i.amountMicroCcd.toString(),
      nomineeCommitmentHex: hex(i.nomineeCommitment),
      sealedHashHex: hex(i.sealedHash),
      attestation: i.attestation ? { heir: AccountAddress.toBase58(i.attestation.heir), proofAnchorHex: hex(i.attestation.proofAnchor), at: i.attestation.at.toISOString() } : null,
      released: i.released,
      declined: declined(i.id),
    })),
    heartbeatKeyHex: v.heartbeatKey ? hex(v.heartbeatKey) : null,
    heartbeatNonce: v.heartbeatNonce.toString(),
    heartbeatStreak: v.heartbeatStreak,
    maxHeartbeatStreak: v.maxHeartbeatStreak,
    ...(v.backupExecutor === undefined ? {} : { backup: v.backupExecutor === null ? null : AccountAddress.toBase58(v.backupExecutor) }),
  };
}

export type TxJson =
  | { status: "pending" }
  | {
      status: "finalized";
      success: true;
      contract: { index: string; subindex: string } | null;
      /** Who signed it, and who paid its fee when that was a sponsor (Concordium sponsored transactions). */
      sender: string | null;
      sponsor: string | null;
      /** For register_data: the registered bytes, hex, so an anchor can be checked from here too. */
      registeredData?: string;
    }
  | { status: "finalized"; success: false; rejectReason: string };

/** Outcome of a transaction, as the web app needs it: pending, or finalized with success and any new contract. */
export async function txJson(chain: { getBlockItemStatus(h: TransactionHash.Type): Promise<BlockItemStatus> }, hashHex: string): Promise<TxJson> {
  const status = await chain.getBlockItemStatus(TransactionHash.fromHexString(hashHex));
  if (status.status !== TransactionStatusEnum.Finalized) return { status: "pending" };
  const s = status.outcome.summary;
  if (!s) return { status: "finalized", success: false, rejectReason: "unknown-outcome" };
  if (s.type !== TransactionSummaryType.AccountTransaction) return { status: "finalized", success: false, rejectReason: "not-an-account-transaction" };
  if (s.transactionType === TransactionKindString.Failed) return { status: "finalized", success: false, rejectReason: s.rejectReason?.tag ?? "unknown" };
  const who = { sender: s.sender ? AccountAddress.toBase58(s.sender) : null, sponsor: s.sponsor ? AccountAddress.toBase58(s.sponsor.sponsor) : null };
  if (s.transactionType === TransactionKindString.InitContract) {
    const a = s.contractInitialized.address;
    return { status: "finalized", success: true, contract: { index: a.index.toString(), subindex: a.subindex.toString() }, ...who };
  }
  if (s.transactionType === TransactionKindString.RegisterData) return { status: "finalized", success: true, contract: null, ...who, registeredData: s.dataRegistered.data };
  return { status: "finalized", success: true, contract: null, ...who };
}
