/**
 * Heir lookup: "No number? Check with your ID."
 *
 * The heir answers the same kind of anchored ID app proof request as a claim.
 * The backend recomputes the nominee commitment for the proven value against
 * every stored salt, in memory, and answers with matches only where the owner
 * has stopped checking in: the estate is in Challenge, or an item was already
 * handed over to this heir's account. Every other case gets the same neutral
 * answer after the same minimum time, so nobody can learn that they were named
 * while the owner still checks in. The proven value is never stored, logged or
 * returned; it lives in one local variable and is dropped.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { AccountAddress } from "@concordium/web-sdk";
import { z } from "zod";
import { credentialValidInMonth, type ClaimChain, type EstateRef } from "./claims.js";
import { COMMITTED_ATTRIBUTES, nomineeCommitment, sameHash, type CommittedAttribute } from "./commitment.js";
import { proofRefusal, safeDetail, type ProofRefusal } from "./proofRefusal.js";

export const StartLookupBody = z.object({ connectionId: z.string().min(1).max(256), attribute: z.enum(COMMITTED_ATTRIBUTES).default("idDocNo") }).strict();
export const CompleteLookupBody = z.object({ lookupId: z.uuid(), presentation: z.unknown() }).strict();

export interface LookupSecrets {
  secretsFor(attribute: CommittedAttribute): { estate: EstateRef; commitment: Uint8Array; salt: Uint8Array }[];
}

export interface LookupMatch {
  estate: { index: string; subindex: string };
  itemId: number;
  /** open: claimable now; claimed: attested, waiting for release; released: handed over to this heir. */
  state: "open" | "claimed" | "released";
}

/** found: false is the one neutral answer, whatever the reason. */
export type LookupResult = { found: true; matches: LookupMatch[] } | { found: false };

export type LookupRefusal = "rate-limited" | "daily-limit" | "unknown-lookup" | "lookup-expired" | ProofRefusal | "need-one-account-credential";

export class LookupRefused extends Error {
  constructor(readonly reason: LookupRefusal, detail?: string) {
    super(detail ? `${reason}: ${detail}` : reason);
    this.name = "LookupRefused";
  }
}

const LOOKUP_TTL_MS = 15 * 60_000;
/** Every completed lookup answers no sooner than this after it starts, so the neutral cases take the same time. */
export const LOOKUP_FLOOR_MS = 3_000;

export interface LookupDeps {
  chain: Pick<ClaimChain, "anchorRequest" | "checkPresentation" | "credentialInfo" | "readEstate">;
  secrets: LookupSecrets;
  resourceId: string;
  /** Rate limit for starting a lookup; each start anchors a request the executor pays for. */
  limit: () => boolean;
  dailyLimit: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  floorMs?: number;
  /** Whose proof a valuable needs now (after a decline, the fallback heir's); undefined when nobody's. Defaults to its own heir. */
  claimant?: (estate: EstateRef, item: { id: number; nomineeCommitment: Uint8Array }) => Uint8Array | undefined;
  /** Operational log. Never receives the proven value or which estate matched. */
  log?: (line: string) => void;
}

export class LookupService {
  private readonly pending = new Map<string, { request: unknown; attribute: CommittedAttribute; expiresAt: number }>();
  private day = "";
  private used = 0;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly floorMs: number;

  constructor(private readonly deps: LookupDeps) {
    this.now = deps.now ?? Date.now;
    this.sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.floorMs = deps.floorMs ?? LOOKUP_FLOOR_MS;
  }

  /** Anchors a proof request that reveals one attribute; the context names no estate. */
  async start(connectionId: string, attribute: CommittedAttribute): Promise<{ lookupId: string; request: unknown; anchorTx: string }> {
    if (!this.deps.limit()) throw new LookupRefused("rate-limited");
    const today = new Date(this.now()).toISOString().slice(0, 10);
    if (today !== this.day) {
      this.day = today;
      this.used = 0;
    }
    if (this.used >= this.deps.dailyLimit) throw new LookupRefused("daily-limit");
    this.used += 1;
    const { request, anchorTx } = await this.deps.chain.anchorRequest({
      nonce: new Uint8Array(randomBytes(32)),
      connectionId,
      resourceId: this.deps.resourceId,
      contextString: "Balcon heir lookup",
      attribute,
    });
    const lookupId = randomUUID();
    this.pending.set(lookupId, { request, attribute, expiresAt: this.now() + LOOKUP_TTL_MS });
    return { lookupId, request, anchorTx };
  }

  /** Checks the proof, then answers with matches or the neutral line, never sooner than the floor. */
  async complete(lookupId: string, presentation: unknown): Promise<LookupResult> {
    const p = this.pending.get(lookupId);
    if (!p) throw new LookupRefused("unknown-lookup");
    this.pending.delete(lookupId);
    if (this.now() > p.expiresAt) throw new LookupRefused("lookup-expired");

    const check = await this.deps.chain.checkPresentation(lookupId, p.request, unwrapPresentation(presentation));
    if (!check.ok) throw new LookupRefused(proofRefusal(check.error), safeDetail(check.error));
    const creds = check.credentials;
    if (creds.length === 1 && creds[0]!.kind === "identity") throw new LookupRefused("identity-credential");
    if (creds.length !== 1 || creds[0]!.kind !== "account" || !creds[0]!.credId) throw new LookupRefused("need-one-account-credential");

    // From here on, every path ends at the same floor.
    const started = this.now();
    let result: LookupResult = { found: false };
    try {
      result = await this.match(p.attribute, creds[0]!.credId!, creds[0]!.revealed[p.attribute]);
    } catch {
      this.deps.log?.("heir lookup: a chain read failed; answered with the neutral line");
      result = { found: false };
    }
    const wait = started + this.floorMs - this.now();
    if (wait > 0) await this.sleep(wait);
    return result;
  }

  private async match(attribute: CommittedAttribute, credId: string, revealed: string | undefined): Promise<LookupResult> {
    const info = await this.deps.chain.credentialInfo(credId);
    if (revealed === undefined || !credentialValidInMonth(info.validFrom, info.validTo, new Date(this.now()))) return { found: false };

    // Compare in memory against every salt; keep only estate and commitment of the hits.
    const hits: { estate: EstateRef; commitment: Uint8Array }[] = [];
    for (const s of this.deps.secrets.secretsFor(attribute)) {
      let c: Uint8Array;
      try {
        c = nomineeCommitment(s.salt, attribute, revealed);
      } catch {
        return { found: false };
      }
      if (sameHash(c, s.commitment)) hits.push({ estate: s.estate, commitment: s.commitment });
    }
    revealed = undefined;

    const matches: LookupMatch[] = [];
    for (const hit of hits) {
      const view = await this.deps.chain.readEstate(hit.estate);
      for (const item of view.items) {
        const claimant = this.deps.claimant ? this.deps.claimant(hit.estate, item) : item.nomineeCommitment;
        if (!claimant || !sameHash(claimant, hit.commitment)) continue;
        const toThisHeir = !!item.attestation && AccountAddress.equals(item.attestation.heir, info.account);
        let state: LookupMatch["state"] | undefined;
        if (item.released) state = toThisHeir ? "released" : undefined;
        else if (view.status.kind === "Challenge") state = item.attestation ? "claimed" : "open";
        if (state) matches.push({ estate: { index: String(hit.estate.index), subindex: String(hit.estate.subindex) }, itemId: item.id, state });
      }
    }
    return matches.length ? { found: true, matches } : { found: false };
  }
}

/** Wallets may wrap the presentation, as a JSON string or an object, under verifiablePresentationJson. */
export function unwrapPresentation(raw: unknown): unknown {
  let v = raw;
  if (v && typeof v === "object" && "verifiablePresentationJson" in v) v = (v as { verifiablePresentationJson: unknown }).verifiablePresentationJson;
  if (typeof v === "string") {
    try {
      return JSON.parse(v);
    } catch {
      return v;
    }
  }
  return v;
}
