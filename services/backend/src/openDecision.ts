/**
 * Agent task (e), opening claims, as a decision. Once an owner's check-in
 * deadline has passed, the agent decides at each look whether to open claims
 * now or allow a short grace, from what it can observe:
 *  - how long the owner has been overdue, and how much grace is left;
 *  - whether the owner's account signed any transaction on-chain since the
 *    last check-in (its next nonce moved), a sign they are alive and forgot;
 *  - whether Balcon's fixed "deadline missed" message reached them.
 *
 * Bounds, enforced here and not left to the model:
 *  - grace lasts at most a quarter of the check-in interval and never more
 *    than three days; after that claims open by rule whatever it decides;
 *  - it only delays the agent's own openChallenge: heirs can open claims
 *    from their page at any time, and the owner's check-in cancels claims;
 *  - the model sees numbers and booleans only (OpenClaimsInput in groq.ts);
 *  - without a model, or if the model fails or answers out of shape, a rule
 *    decides: grace only if the owner signed on-chain since checking in;
 *  - every decision, open or grace, goes into the hash-chained action log
 *    with its record (inputs, action, reason), published at GET /api/agent/log.
 */
import { createHash } from "node:crypto";
import { AccountAddress } from "@concordium/web-sdk";
import type { EstateRef } from "./claims.js";
import type { EstateView } from "./contract.js";
import type { OpenClaimsInput, OpenClaimsOutput } from "./groq.js";
import type { ActionEntry } from "./heirChat.js";

/** The most grace, as a fraction of the check-in interval. */
export const MAX_GRACE_FRACTION = 0.25;
/** And never more than this. */
export const MAX_GRACE_MS = 3 * 24 * 3_600_000;
/** Looks again at most every twentieth of the interval, and never more often than this. */
export const MIN_LOOK_EVERY_MS = 30_000;

export interface OpenDecisionDeps {
  /** The owner account's next nonce: it moves whenever the owner signs a transaction. */
  ownerNonce(owner: AccountAddress.Type): Promise<bigint>;
  /** True if the owner linked Telegram for this estate. */
  ownerOnTelegram(estate: EstateRef): boolean;
  model?: { name: string; openClaims(input: OpenClaimsInput): Promise<OpenClaimsOutput> };
  logAction(e: ActionEntry): void;
  log(line: string): void;
  now(): number;
  loadMemory?(estate: EstateRef): string | undefined;
  saveMemory?(estate: EstateRef, memory: string): void;
}

interface Memory {
  checkinAt: number;
  baselineNonce?: string;
  /** When the baseline nonce was read. */
  baselineAt?: number;
  lastLookAt?: number;
  graceLooks: number;
  /** How far into each earlier period the owner checked in, oldest first, at most five. */
  history?: number[];
}

/**
 * What "the owner signed on-chain since checking in" was read from, so anyone
 * can check it against the chain: the owner's account, the check-in time the
 * contract holds, and the account's next nonce when Balcon noted the baseline
 * (and when it noted it) and when it looked. Any transaction the owner signed after the check-in
 * moves the nonce; the owner's account transactions on testnet show which.
 */
export function onChainEvidence(view: Pick<EstateView, "owner" | "lastCheckin">, baselineNonce: string | null, baselineAt: number | undefined, observedNonce: string | null) {
  return {
    owner: AccountAddress.toBase58(view.owner),
    checkinAt: view.lastCheckin.toISOString(),
    baselineNonce,
    baselineAt: baselineAt === undefined ? null : new Date(baselineAt).toISOString(),
    observedNonce,
  };
}

export function ruleOpenDecision(input: OpenClaimsInput): OpenClaimsOutput {
  if (input.ownerSignedOnChainSinceCheckin === true && input.graceMinutesLeft > 0) {
    return { action: "grace", reason: "The owner has signed on-chain since checking in, so they are probably alive; a little more time before telling the heirs." };
  }
  return { action: "open", reason: "There is no sign of the owner since the last check-in." };
}

const key = (e: EstateRef) => `${e.index},${e.subindex}`;
const round = (n: number) => Math.round(n * 100) / 100;

export class OpenDecider {
  private readonly memory = new Map<string, Memory>();

  constructor(private readonly d: OpenDecisionDeps) {}

  private recall(estate: EstateRef, checkinAt: number, intervalMs?: number): Memory {
    let m = this.memory.get(key(estate));
    if (!m) {
      try {
        const saved = this.d.loadMemory?.(estate);
        if (saved) m = JSON.parse(saved) as Memory;
      } catch {
        m = undefined;
      }
    }
    if (!m || m.checkinAt !== checkinAt) {
      // A new check-in: how far into the last period it came is kept, as the liveness watch keeps it.
      const history = m?.history ?? [];
      const late = m && intervalMs ? [...history, Math.min(2, Math.max(0, (checkinAt - m.checkinAt) / intervalMs))].slice(-5) : history;
      m = { checkinAt, graceLooks: 0, history: late };
    }
    return m;
  }

  private keep(estate: EstateRef, m: Memory): void {
    this.memory.set(key(estate), m);
    this.d.saveMemory?.(estate, JSON.stringify(m));
  }

  /** The owner's nonce noted for this check-in, if any: the liveness watch starts from the same point, so both agents agree on "signed since checking in". */
  baseline(estate: EstateRef, checkinAt: number): { nonce: bigint; at: number | undefined } | undefined {
    const m = this.recall(estate, checkinAt);
    return m.baselineNonce === undefined ? undefined : { nonce: BigInt(m.baselineNonce), at: m.baselineAt };
  }

  /** On every pass while the estate is Active and not overdue: notes the owner's nonce once per check-in, as the baseline. */
  async observe(estate: EstateRef, view: EstateView): Promise<void> {
    if (view.status.kind !== "Active") return;
    const m = this.recall(estate, view.lastCheckin.getTime(), Number(view.checkinIntervalMs));
    if (m.baselineNonce !== undefined) return;
    try {
      m.baselineNonce = String(await this.d.ownerNonce(view.owner));
      m.baselineAt = this.d.now();
      this.keep(estate, m);
    } catch {
      // Next pass.
    }
  }

  /**
   * For an overdue Active estate, past the clock margin: open now or grace.
   * Between looks the last grace stands; past the most grace, open.
   */
  async decide(estate: EstateRef, view: EstateView, deadline: number): Promise<"open" | "grace"> {
    const now = this.d.now();
    const interval = Number(view.checkinIntervalMs);
    const maxGrace = Math.min(interval * MAX_GRACE_FRACTION, MAX_GRACE_MS);
    const overdue = now - deadline;
    if (overdue >= maxGrace) return "open";
    const m = this.recall(estate, view.lastCheckin.getTime(), interval);
    if (m.lastLookAt !== undefined && now - m.lastLookAt < Math.max(MIN_LOOK_EVERY_MS, interval / 20)) return "grace";
    m.lastLookAt = now;

    let signed: boolean | null = null;
    let observedNonce: string | null = null;
    if (m.baselineNonce !== undefined) {
      try {
        const n = await this.d.ownerNonce(view.owner);
        observedNonce = String(n);
        signed = n > BigInt(m.baselineNonce);
      } catch {
        signed = null;
      }
    }
    const input: OpenClaimsInput = {
      task: "open-claims",
      intervalMinutes: round(interval / 60_000),
      minutesOverdue: round(overdue / 60_000),
      graceMinutesLeft: round(Math.max(0, maxGrace - overdue) / 60_000),
      ownerSignedOnChainSinceCheckin: signed,
      ownerWarnedOnTelegram: this.d.ownerOnTelegram(estate),
      graceLooksSoFar: Math.min(100, m.graceLooks),
      pastCheckinFractions: (m.history ?? []).map((h) => round(h)),
    };

    let out = ruleOpenDecision(input);
    let wording: "model" | "rule" = "rule";
    if (this.d.model) {
      try {
        out = await this.d.model.openClaims(input);
        wording = "model";
      } catch (e) {
        this.d.log(`open-claims <${key(estate)}>: the model failed, the rule decides: ${(e as Error).message}`);
      }
    }
    if (out.action === "grace") m.graceLooks += 1;
    this.keep(estate, m);

    const model = wording === "model" ? this.d.model!.name : null;
    const evidence = onChainEvidence(view, m.baselineNonce ?? null, m.baselineAt, observedNonce);
    const record = JSON.stringify({ contract: key(estate), deadline: new Date(deadline).toISOString(), input, evidence, action: out.action, reason: out.reason, wording, model });
    this.d.logAction({ estate, action: "open-decision", outputHash: createHash("sha256").update(record).digest("hex"), wording, model, at: now, detail: record });
    this.d.log(`open-claims <${key(estate)}>: ${out.action} (${wording}, ${round(overdue / 60_000)} min overdue): ${out.reason}`);
    return out.action;
  }
}
