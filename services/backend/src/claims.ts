/**
 * Heir claims: from an anchored proof request to attestClaim, then release.
 *
 * Deterministic code only. Nothing here is driven by a language model, and the
 * heir's payout account is never taken from anything the claimant sends: it is
 * the account that owns the credential behind the verified proof.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { AccountAddress } from "@concordium/web-sdk";
import { z } from "zod";
import { nomineeCommitment, sameHash, type CommittedAttribute } from "./commitment.js";
import type { EstateView } from "./contract.js";

export interface EstateRef {
  index: bigint;
  subindex: bigint;
}

/** What the executor backend keeps per item: never on-chain. */
export interface NomineeSecret {
  salt: Uint8Array;
  attribute: CommittedAttribute;
}

/** Salts are kept by the commitment they produced: the owner commits before the item exists on-chain. */
export interface SecretStore {
  get(estate: EstateRef, commitment: Uint8Array): NomineeSecret | undefined;
}

/** A presentation after the SDK checked it, reduced to what the claim rules read. */
export interface CheckedCredential {
  kind: "account" | "identity";
  /** Credential registration id (hex), for account credentials. */
  credId?: string;
  /** Revealed attribute values, by tag. */
  revealed: Record<string, string>;
}

export type PresentationCheck =
  | { ok: true; credentials: CheckedCredential[]; auditRecord: unknown }
  | { ok: false; error: string };

/** Everything that touches the chain. The real one is in node.ts. */
export interface ClaimChain {
  /** Creates the V1 verification request for one attribute reveal and anchors it on-chain. */
  anchorRequest(args: { nonce: Uint8Array; connectionId: string; resourceId: string; contextString: string; attribute: CommittedAttribute }): Promise<{ request: unknown; anchorTx: string }>;
  /** Runs the SDK's full check of a presentation against our request (context, proof, active credentials, request anchor, statements). */
  checkPresentation(claimId: string, request: unknown, presentation: unknown): Promise<PresentationCheck>;
  /** The account a credential belongs to and its validity months (YYYYMM), read from the chain. */
  credentialInfo(credId: string): Promise<{ account: AccountAddress.Type; validFrom: string; validTo: string }>;
  readEstate(estate: EstateRef): Promise<EstateView>;
  /** Registers the audit record anchor; returns its transaction and the 32-byte anchor hash. */
  anchorAuditRecord(auditRecord: unknown): Promise<{ anchorTx: string; anchorHash: Uint8Array }>;
  /** Submits attestClaim from the executor and waits for a successful finalized outcome. */
  attestClaim(estate: EstateRef, itemId: number, heir: AccountAddress.Type, proofAnchor: Uint8Array): Promise<string>;
  /** Submits release from the executor and waits for a successful finalized outcome. */
  release(estate: EstateRef, itemId: number): Promise<string>;
  /** Submits openChallenge (callable by anyone) from the executor, which pays its fee. */
  openChallenge(estate: EstateRef): Promise<string>;
}

export type ClaimRefusal =
  | "unknown-claim"
  | "claim-expired"
  | "claim-used"
  | "no-secret"
  | "proof-invalid"
  | "need-one-account-credential"
  | "attribute-missing"
  | "no-match"
  | "estate-not-in-challenge"
  | "item-not-found"
  | "item-released"
  | "item-attested"
  | "heir-is-owner-or-executor"
  | "credential-expired"
  | "estate-settled"
  | "check-in-not-missed";

export class ClaimRefused extends Error {
  constructor(readonly reason: ClaimRefusal, detail?: string) {
    super(detail ? `${reason}: ${detail}` : reason);
    this.name = "ClaimRefused";
  }
}

interface PendingClaim {
  estate: EstateRef;
  itemId: number;
  attribute: CommittedAttribute;
  request: unknown;
  anchorTx: string;
  expiresAt: number;
  used: boolean;
}

export interface ClaimResult {
  heir: string;
  requestAnchorTx: string;
  auditAnchorTx: string;
  attestTx: string;
  /** Opens this valuable's handover plan once it is released. Kept by the heir's browser only. */
  accessToken?: string;
}

const CLAIM_TTL_MS = 15 * 60_000;
/** Slot time can trail this clock by a few seconds. */
export const OPEN_MARGIN_MS = 10_000;

/** Request body for completing a claim. Strict: a payout account or any other extra field is refused. */
export const CompleteClaimBody = z.object({ claimId: z.uuid(), presentation: z.unknown() }).strict();

/**
 * Credential validity is stored by month (YYYYMM). A credential is valid from
 * the first day of validFrom through the last day of validTo, in UTC.
 */
export function credentialValidInMonth(validFrom: string, validTo: string, now: Date): boolean {
  const ym = /^\d{6}$/;
  if (!ym.test(validFrom) || !ym.test(validTo)) return false;
  const current = now.getUTCFullYear() * 100 + (now.getUTCMonth() + 1);
  return Number(validFrom) <= current && current <= Number(validTo);
}

export class ClaimService {
  private readonly pending = new Map<string, PendingClaim>();

  constructor(
    private readonly chain: ClaimChain,
    private readonly secrets: SecretStore,
    private readonly resourceId: string,
    private readonly now: () => number = Date.now,
    private readonly onAttested: (estate: EstateRef) => void = () => {},
    private readonly issueAccess?: (estate: EstateRef, itemId: number, heir: string) => string,
  ) {}

  /** Step 1: anchor a proof request asking the heir to reveal the committed attribute. */
  async startClaim(estate: EstateRef, itemId: number, connectionId: string): Promise<{ claimId: string; request: unknown; anchorTx: string }> {
    const view = await this.chain.readEstate(estate);
    const item = this.checkClaimable(view, itemId);
    const secret = this.secrets.get(estate, item.nomineeCommitment);
    if (!secret) throw new ClaimRefused("no-secret");
    const claimId = randomUUID();
    const { request, anchorTx } = await this.chain.anchorRequest({
      nonce: new Uint8Array(randomBytes(32)),
      connectionId,
      resourceId: this.resourceId,
      contextString: `Balcon claim: estate <${estate.index},${estate.subindex}> item ${itemId}`,
      attribute: secret.attribute,
    });
    this.pending.set(claimId, { estate, itemId, attribute: secret.attribute, request, anchorTx, expiresAt: this.now() + CLAIM_TTL_MS, used: false });
    return { claimId, request, anchorTx };
  }

  /** Step 2: check the heir's presentation and, only if every rule holds, attest on-chain. */
  async completeClaim(claimId: string, presentation: unknown): Promise<ClaimResult> {
    const claim = this.pending.get(claimId);
    if (!claim) throw new ClaimRefused("unknown-claim");
    if (claim.used) throw new ClaimRefused("claim-used");
    if (this.now() > claim.expiresAt) throw new ClaimRefused("claim-expired");
    // One presentation per request, whatever the outcome: a refused proof
    // cannot be retried against the same anchored request.
    claim.used = true;

    const check = await this.chain.checkPresentation(claimId, claim.request, presentation);
    if (!check.ok) throw new ClaimRefused("proof-invalid", check.error);

    // The payout account must come from the proof, so the proof must be about
    // exactly one account credential.
    const creds = check.credentials;
    if (creds.length !== 1 || creds[0]!.kind !== "account" || !creds[0]!.credId) {
      throw new ClaimRefused("need-one-account-credential");
    }
    const cred = creds[0]!;
    const value = cred.revealed[claim.attribute];
    if (value === undefined) throw new ClaimRefused("attribute-missing");

    // Fresh read: the owner may have checked in since the claim started.
    const view = await this.chain.readEstate(claim.estate);
    const item = this.checkClaimable(view, claim.itemId);
    const secret = this.secrets.get(claim.estate, item.nomineeCommitment);
    if (!secret || secret.attribute !== claim.attribute) throw new ClaimRefused("no-secret");
    if (!sameHash(nomineeCommitment(secret.salt, claim.attribute, value), item.nomineeCommitment)) {
      throw new ClaimRefused("no-match");
    }

    const info = await this.chain.credentialInfo(cred.credId!);
    if (!credentialValidInMonth(info.validFrom, info.validTo, new Date(this.now()))) {
      throw new ClaimRefused("credential-expired");
    }
    const heir = info.account;
    if (AccountAddress.equals(heir, view.owner) || AccountAddress.equals(heir, view.executor)) {
      throw new ClaimRefused("heir-is-owner-or-executor");
    }

    const { anchorTx: auditAnchorTx, anchorHash } = await this.chain.anchorAuditRecord(check.auditRecord);
    const attestTx = await this.chain.attestClaim(claim.estate, claim.itemId, heir, anchorHash);
    this.onAttested(claim.estate);
    const heir58 = AccountAddress.toBase58(heir);
    const accessToken = this.issueAccess?.(claim.estate, claim.itemId, heir58);
    return { heir: heir58, requestAnchorTx: claim.anchorTx, auditAnchorTx, attestTx, ...(accessToken ? { accessToken } : {}) };
  }

  /**
   * Opens claims once the owner has missed the check-in deadline. The contract
   * enforces the deadline too; the margin covers the gap between this clock and
   * the chain's slot time, so the executor does not pay for a rejected call.
   */
  async openClaims(estate: EstateRef): Promise<{ opened: boolean; tx?: string }> {
    const view = await this.chain.readEstate(estate);
    if (view.status.kind === "Challenge") return { opened: false };
    if (view.status.kind !== "Active") throw new ClaimRefused("estate-settled");
    const deadline = view.lastCheckin.getTime() + Number(view.checkinIntervalMs);
    if (this.now() <= deadline + OPEN_MARGIN_MS) throw new ClaimRefused("check-in-not-missed");
    return { opened: true, tx: await this.chain.openChallenge(estate) };
  }

  /**
   * Releases every attested item whose challenge period has passed. The
   * contract enforces the timing too; this only avoids sending calls that
   * would be rejected.
   */
  async releaseDue(estate: EstateRef): Promise<{ itemId: number; tx: string }[]> {
    const view = await this.chain.readEstate(estate);
    if (view.status.kind !== "Challenge") return [];
    const now = BigInt(this.now());
    const done: { itemId: number; tx: string }[] = [];
    for (const item of view.items) {
      if (item.released || !item.attestation) continue;
      if (now < BigInt(item.attestation.at.getTime()) + view.challengePeriodMs) continue;
      done.push({ itemId: item.id, tx: await this.chain.release(estate, item.id) });
    }
    return done;
  }

  private checkClaimable(view: EstateView, itemId: number) {
    if (view.status.kind !== "Challenge") throw new ClaimRefused("estate-not-in-challenge");
    const item = view.items.find((i) => i.id === itemId);
    if (!item) throw new ClaimRefused("item-not-found");
    if (item.released) throw new ClaimRefused("item-released");
    if (item.attestation) throw new ClaimRefused("item-attested");
    return item;
  }
}
