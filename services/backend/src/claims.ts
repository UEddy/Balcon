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
import { declineRecord, sha256hex, type FallbackChoice } from "./fallback.js";
import type { ActionEntry } from "./heirChat.js";
import { proofRefusal, safeDetail, type ProofRefusal } from "./proofRefusal.js";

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
  | ProofRefusal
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
  | "check-in-not-missed"
  | "no-fallback"
  | "item-declined"
  | "not-claimed"
  | "not-your-item"
  | "rate-limited";

export class ClaimRefused extends Error {
  constructor(readonly reason: ClaimRefusal, detail?: string) {
    super(detail ? `${reason}: ${detail}` : reason);
    this.name = "ClaimRefused";
  }
}

export type ClaimPurpose = "claim" | "decline" | "ready" | "reopen";

/** A new handover key for a browser, after the heir proved again that they are the account the contract attested. */
export interface ReopenResult {
  reopened: true;
  account: string;
  accessToken: string;
  requestAnchorTx: string;
}

/** An heir's practice proof while the owner still checks in: nothing is attested or paid. */
export interface ReadyResult {
  ready: true;
  /** The account behind the proof, where this valuable would be paid. */
  account: string;
  requestAnchorTx: string;
}

/**
 * Declines, and the fallbacks they lead to. Without these deps a decline is
 * refused with no-fallback and every valuable is claimable by its own heir only.
 */
export interface DeclineDeps {
  /** The owner's choice in force (anchored on-chain) for the heir behind this commitment. */
  fallback(estate: EstateRef, itemCommitment: Uint8Array): { choice: FallbackChoice; recordHash: string } | undefined;
  /** A recorded decline of this valuable, with the fallback it followed. */
  declined(estate: EstateRef, itemId: number): { choice: FallbackChoice } | undefined;
  /** Records a decline once; false if the valuable was already declined. */
  putDecline(estate: EstateRef, itemId: number, fallbackRecordHash: string, declineTx: string, at: number): boolean;
  /** Registers a 32-byte hash on-chain; returns the transaction. */
  anchor(hash: Uint8Array): Promise<string>;
  logAction(e: ActionEntry): void;
  /** Told after a decline, so whoever the valuable now goes to can be let know. */
  onDeclined?(estate: EstateRef, itemId: number): void;
}

export interface DeclineResult {
  declined: true;
  requestAnchorTx: string;
  auditAnchorTx: string;
  declineTx: string;
  /** Where the valuable goes now. */
  fallback: FallbackChoice["kind"];
  /** Present when the fallback could be attested at once (a charity, or another heir who already proved their ID). */
  attestTx?: string;
}

interface PendingClaim {
  purpose: ClaimPurpose;
  /** The commitment the proof must match: the heir's own, or the fallback heir's after a decline. */
  claimant: Uint8Array;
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

/** Keeps pending proof requests across a restart. Each is JSON with its expiry; the request serialises with its toJSON. */
export interface PendingStore {
  put(id: string, json: string, expiresAt: number): void;
  get(id: string): string | undefined;
  drop(id: string): void;
}

function encodePending(c: PendingClaim): string {
  return JSON.stringify({ ...c, claimant: Buffer.from(c.claimant).toString("hex"), estate: { index: String(c.estate.index), subindex: String(c.estate.subindex) } });
}

function decodePending(json: string): PendingClaim {
  const j = JSON.parse(json) as Omit<PendingClaim, "claimant" | "estate"> & { claimant: string; estate: { index: string; subindex: string } };
  return { ...j, claimant: new Uint8Array(Buffer.from(j.claimant, "hex")), estate: { index: BigInt(j.estate.index), subindex: BigInt(j.estate.subindex) } };
}

export class ClaimService {
  private readonly pending = new Map<string, PendingClaim>();
  /** Set after construction where there is a database (main.ts); tests run without one. */
  pendingStore?: PendingStore;

  constructor(
    private readonly chain: ClaimChain,
    private readonly secrets: SecretStore,
    private readonly resourceId: string,
    private readonly now: () => number = Date.now,
    private readonly onAttested: (estate: EstateRef) => void = () => {},
    private readonly issueAccess?: (estate: EstateRef, itemId: number, heir: string) => string,
    private readonly declines?: DeclineDeps,
    /** Each start anchors a proof request the executor pays for; false refuses it. Keyed by estate and valuable. */
    private readonly limit?: (key: string) => boolean,
  ) {}

  /**
   * Whose proof a valuable needs now: its heir's, or after a decline the backup
   * heir's or the other heir's. Undefined after a decline to a charity, which
   * is attested at once and claimable by nobody.
   */
  claimantOf(estate: EstateRef, item: { id: number; nomineeCommitment: Uint8Array }): Uint8Array | undefined {
    const d = this.declines?.declined(estate, item.id);
    if (!d) return item.nomineeCommitment;
    return d.choice.kind === "charity" ? undefined : new Uint8Array(Buffer.from(d.choice.commitmentHex, "hex"));
  }

  /** Step 1: anchor a proof request asking the heir (or fallback heir) to reveal the committed attribute. To decline, purpose is "decline". */
  async startClaim(estate: EstateRef, itemId: number, connectionId: string, purpose: ClaimPurpose = "claim"): Promise<{ claimId: string; request: unknown; anchorTx: string }> {
    const view = await this.chain.readEstate(estate);
    const item = this.checkFor(purpose, view, itemId);
    const claimant = this.claimantOf(estate, item);
    if (!claimant) throw new ClaimRefused("item-declined");
    if (purpose === "decline") {
      // One decline per valuable, by its own heir, and only with a fallback the owner set and anchored.
      if (this.declines?.declined(estate, itemId)) throw new ClaimRefused("item-declined");
      if (!this.declines?.fallback(estate, item.nomineeCommitment)) throw new ClaimRefused("no-fallback");
    }
    const secret = this.secrets.get(estate, claimant);
    if (!secret) throw new ClaimRefused("no-secret");
    if (this.limit && !this.limit(`${estate.index},${estate.subindex}:${itemId}`)) throw new ClaimRefused("rate-limited");
    const at = this.now();
    for (const [id, c] of this.pending) if (at > c.expiresAt) this.pending.delete(id);
    const claimId = randomUUID();
    const { request, anchorTx } = await this.chain.anchorRequest({
      nonce: new Uint8Array(randomBytes(32)),
      connectionId,
      resourceId: this.resourceId,
      contextString: `Balcon ${purpose}: estate <${estate.index},${estate.subindex}> item ${itemId}`,
      attribute: secret.attribute,
    });
    const pending: PendingClaim = { purpose, claimant, estate, itemId, attribute: secret.attribute, request, anchorTx, expiresAt: this.now() + CLAIM_TTL_MS, used: false };
    this.pending.set(claimId, pending);
    this.pendingStore?.put(claimId, encodePending(pending), pending.expiresAt);
    return { claimId, request, anchorTx };
  }

  /** Step 2 of a claim: check the presentation and, only if every rule holds, attest on-chain. */
  async completeClaim(claimId: string, presentation: unknown): Promise<ClaimResult> {
    return this.complete(claimId, presentation, "claim") as Promise<ClaimResult>;
  }

  /** Step 2 of a decline: the same checks, then the decline is recorded and the owner's fallback followed. */
  async completeDecline(claimId: string, presentation: unknown): Promise<DeclineResult> {
    return this.complete(claimId, presentation, "decline") as Promise<DeclineResult>;
  }

  /**
   * A ready check: the same proof and the same match against the owner's record
   * as a claim, while the owner still checks in. The heir learns their ID works
   * and which account would be paid; nothing is attested, anchored beyond the
   * request, or paid. Anyone holding the link learns only whether they are the
   * person named for it, which the owner's message already told them.
   */
  async completeReady(claimId: string, presentation: unknown): Promise<ReadyResult> {
    return this.complete(claimId, presentation, "ready") as Promise<ReadyResult>;
  }

  /**
   * Opening a claimed valuable again from another browser: the handover key
   * lives only in the browser that claimed, so an heir who lost it proves their
   * ID once more. The same proof, the same match against the owner's record,
   * and the account behind it must be the one the contract attested. Nothing
   * on-chain changes; the request itself is anchored like any other.
   */
  async completeReopen(claimId: string, presentation: unknown): Promise<ReopenResult> {
    return this.complete(claimId, presentation, "reopen") as Promise<ReopenResult>;
  }

  private checkFor(purpose: ClaimPurpose, view: EstateView, itemId: number) {
    if (purpose === "ready") return this.checkReadyable(view, itemId);
    if (purpose === "reopen") return this.checkReopenable(view, itemId);
    return this.checkClaimable(view, itemId);
  }

  /** Reopening needs a valuable the contract has attested to someone, released or not. */
  private checkReopenable(view: EstateView, itemId: number) {
    const item = view.items.find((i) => i.id === itemId);
    if (!item) throw new ClaimRefused("item-not-found");
    if (!item.attestation) throw new ClaimRefused("not-claimed");
    return item;
  }

  private async complete(claimId: string, presentation: unknown, purpose: ClaimPurpose): Promise<ClaimResult | DeclineResult | ReadyResult | ReopenResult> {
    let claim = this.pending.get(claimId);
    if (!claim) {
      // Started before a restart: the anchored request is kept in the database until used or expired.
      const saved = this.pendingStore?.get(claimId);
      if (saved) {
        claim = decodePending(saved);
        this.pending.set(claimId, claim);
      }
    }
    // A claim's proof cannot complete a decline, nor the other way round.
    if (!claim || claim.purpose !== purpose) throw new ClaimRefused("unknown-claim");
    if (claim.used) throw new ClaimRefused("claim-used");
    if (this.now() > claim.expiresAt) throw new ClaimRefused("claim-expired");
    // One presentation per request, whatever the outcome: a refused proof
    // cannot be retried against the same anchored request.
    claim.used = true;
    this.pendingStore?.drop(claimId);

    const check = await this.chain.checkPresentation(claimId, claim.request, presentation);
    if (!check.ok) throw new ClaimRefused(proofRefusal(check.error), safeDetail(check.error));

    // The payout account must come from the proof, so the proof must be about
    // exactly one account credential.
    const creds = check.credentials;
    if (creds.length === 1 && creds[0]!.kind === "identity") throw new ClaimRefused("identity-credential");
    if (creds.length !== 1 || creds[0]!.kind !== "account" || !creds[0]!.credId) {
      throw new ClaimRefused("need-one-account-credential");
    }
    const cred = creds[0]!;
    const value = cred.revealed[claim.attribute];
    if (value === undefined) throw new ClaimRefused("attribute-missing");

    // Fresh read: the owner may have checked in, or the valuable been declined, since the claim started.
    const view = await this.chain.readEstate(claim.estate);
    const item = this.checkFor(claim.purpose, view, claim.itemId);
    const claimant = this.claimantOf(claim.estate, item);
    if (!claimant || !sameHash(claimant, claim.claimant)) throw new ClaimRefused("item-declined");
    if (claim.purpose === "decline" && this.declines?.declined(claim.estate, claim.itemId)) throw new ClaimRefused("item-declined");
    const secret = this.secrets.get(claim.estate, claimant);
    if (!secret || secret.attribute !== claim.attribute) throw new ClaimRefused("no-secret");
    if (!sameHash(nomineeCommitment(secret.salt, claim.attribute, value), claimant)) {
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

    if (claim.purpose === "ready") return { ready: true, account: AccountAddress.toBase58(heir), requestAnchorTx: claim.anchorTx };
    if (claim.purpose === "reopen") {
      // Only the account the contract attested gets a key: the same proof from any other account opens nothing.
      if (!item.attestation || !AccountAddress.equals(item.attestation.heir, heir)) throw new ClaimRefused("not-your-item");
      const accessToken = this.issueAccess?.(claim.estate, claim.itemId, AccountAddress.toBase58(heir));
      if (!accessToken) throw new ClaimRefused("not-claimed");
      return { reopened: true, account: AccountAddress.toBase58(heir), accessToken, requestAnchorTx: claim.anchorTx };
    }
    if (claim.purpose === "decline") return this.decline(claim, view, item, check.auditRecord);

    const { anchorTx: auditAnchorTx, anchorHash } = await this.chain.anchorAuditRecord(check.auditRecord);
    const attestTx = await this.chain.attestClaim(claim.estate, claim.itemId, heir, anchorHash);
    this.onAttested(claim.estate);
    const heir58 = AccountAddress.toBase58(heir);
    const accessToken = this.issueAccess?.(claim.estate, claim.itemId, heir58);
    return { heir: heir58, requestAnchorTx: claim.anchorTx, auditAnchorTx, attestTx, ...(accessToken ? { accessToken } : {}) };
  }

  /**
   * The heir proved who they are and declines. The proof check is anchored as
   * for a claim, then the decline itself, naming the fallback record it
   * follows. A charity, or another heir who already proved their ID for one of
   * their own valuables, is attested at once; a backup heir, or another heir
   * who has not, proves their ID for this valuable. Either way the waiting
   * period runs from that attestation, as for any claim.
   */
  private async decline(claim: PendingClaim, view: EstateView, item: EstateView["items"][number], auditRecord: unknown): Promise<DeclineResult> {
    const d = this.declines;
    const fallback = d?.fallback(claim.estate, item.nomineeCommitment);
    if (!d || !fallback) throw new ClaimRefused("no-fallback");
    const { anchorTx: auditAnchorTx, anchorHash } = await this.chain.anchorAuditRecord(auditRecord);
    const record = declineRecord(claim.estate, claim.itemId, Buffer.from(item.nomineeCommitment).toString("hex"), Buffer.from(anchorHash).toString("hex"), fallback.recordHash);
    const declineHash = new Uint8Array(Buffer.from(sha256hex(record), "hex"));
    const declineTx = await d.anchor(declineHash);
    if (!d.putDecline(claim.estate, claim.itemId, fallback.recordHash, declineTx, this.now())) throw new ClaimRefused("item-declined");
    d.logAction({ estate: claim.estate, itemId: claim.itemId, action: "decline", outputHash: sha256hex(record), wording: "rule", model: null, at: this.now() });

    const c = fallback.choice;
    let to: AccountAddress.Type | undefined;
    if (c.kind === "charity") to = AccountAddress.fromBase58(c.account);
    else if (c.kind === "other-heir") {
      const other = new Uint8Array(Buffer.from(c.commitmentHex, "hex"));
      to = view.items.find((i) => i.attestation && sameHash(i.nomineeCommitment, other))?.attestation?.heir;
    }
    let attestTx: string | undefined;
    if (to) {
      attestTx = await this.chain.attestClaim(claim.estate, claim.itemId, to, declineHash);
      this.onAttested(claim.estate);
    }
    d.onDeclined?.(claim.estate, claim.itemId);
    return { declined: true, requestAnchorTx: claim.anchorTx, auditAnchorTx, declineTx, fallback: c.kind, ...(attestTx ? { attestTx } : {}) };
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

  /** A ready check needs the valuable still waiting for its heir, before or during claims. */
  private checkReadyable(view: EstateView, itemId: number) {
    if (view.status.kind === "Settled") throw new ClaimRefused("estate-settled");
    const item = view.items.find((i) => i.id === itemId);
    if (!item) throw new ClaimRefused("item-not-found");
    if (item.released) throw new ClaimRefused("item-released");
    if (item.attestation) throw new ClaimRefused("item-attested");
    return item;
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
