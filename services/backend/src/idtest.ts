/**
 * ID app test flow: anchor a real V1 proof request, let the Concordium ID app
 * answer it, and report what the backend verified. Proves the phone path
 * before any estate depends on it. Off unless BALCON_IDTEST_ENABLED=true, and
 * capped per day because each request anchor costs the executor a fee.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { AccountAddress } from "@concordium/web-sdk";
import { z } from "zod";
import { credentialValidInMonth, type ClaimChain } from "./claims.js";
import { COMMITTED_ATTRIBUTES, normaliseValue, type CommittedAttribute } from "./commitment.js";

export const IdTestRequestBody = z
  .object({ connectionId: z.string().min(1).max(256), attribute: z.enum(COMMITTED_ATTRIBUTES).default("idDocNo") })
  .strict();
export const IdTestVerifyBody = z.object({ testId: z.uuid(), presentation: z.unknown() }).strict();

export interface IdTestReport {
  ok: boolean;
  error?: string;
  credentials?: {
    kind: "account" | "identity";
    account?: string;
    validFrom?: string;
    validTo?: string;
    validThisMonth?: boolean;
    /** Revealed values, masked to their last two characters. */
    revealed: Record<string, string>;
  }[];
}

/** Masks a revealed value: its length and last two normalised characters only. */
export function mask(value: string): string {
  const v = normaliseValue(value);
  return v.length <= 2 ? "*".repeat(v.length) : "*".repeat(v.length - 2) + v.slice(-2);
}

export class IdTestService {
  private readonly pending = new Map<string, { request: unknown; attribute: CommittedAttribute; expiresAt: number }>();
  private day = "";
  private used = 0;

  constructor(
    private readonly chain: Pick<ClaimChain, "anchorRequest" | "checkPresentation" | "credentialInfo">,
    private readonly resourceId: string,
    private readonly dailyLimit: number,
    private readonly now: () => number = Date.now,
  ) {}

  async request(connectionId: string, attribute: CommittedAttribute) {
    const today = new Date(this.now()).toISOString().slice(0, 10);
    if (today !== this.day) {
      this.day = today;
      this.used = 0;
    }
    if (this.used >= this.dailyLimit) return { ok: false as const, error: "daily-limit" };
    this.used += 1;
    const { request, anchorTx } = await this.chain.anchorRequest({
      nonce: new Uint8Array(randomBytes(32)),
      connectionId,
      resourceId: this.resourceId,
      contextString: "Balcon ID app test",
      attribute,
    });
    const testId = randomUUID();
    this.pending.set(testId, { request, attribute, expiresAt: this.now() + 15 * 60_000 });
    return { ok: true as const, testId, request, anchorTx };
  }

  async verify(testId: string, presentation: unknown): Promise<IdTestReport> {
    const p = this.pending.get(testId);
    if (!p || this.now() > p.expiresAt) return { ok: false, error: "unknown-or-expired-test" };
    this.pending.delete(testId);
    const check = await this.chain.checkPresentation(testId, p.request, unwrapPresentation(presentation));
    if (!check.ok) return { ok: false, error: check.error };
    const credentials = await Promise.all(
      check.credentials.map(async (c) => {
        const revealed = Object.fromEntries(Object.entries(c.revealed).map(([k, v]) => [k, mask(v)]));
        if (c.kind !== "account" || !c.credId) return { kind: c.kind, revealed };
        const info = await this.chain.credentialInfo(c.credId);
        return {
          kind: c.kind,
          account: AccountAddress.toBase58(info.account),
          validFrom: info.validFrom,
          validTo: info.validTo,
          validThisMonth: credentialValidInMonth(info.validFrom, info.validTo, new Date(this.now())),
          revealed,
        };
      }),
    );
    return { ok: true, credentials };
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
