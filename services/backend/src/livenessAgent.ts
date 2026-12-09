/**
 * Agent task (d), the liveness watch, as a decision: for an owner who linked
 * Telegram, the agent decides during each check-in period whether to remind
 * them now or wait, from what it can observe:
 *  - how much of the period has passed;
 *  - whether the owner's account signed any transaction on-chain since the
 *    last check-in (its next nonce moved), and how long ago it first saw that;
 *  - how late the owner checked in on earlier periods.
 *
 * Bounds, enforced here and not left to the model:
 *  - it decides only about one judged reminder per period, between a quarter
 *    of the period and the point where a fifth is left. The fixed reminders
 *    (a fifth left, missed, claims open) are sent by rule whatever it decides;
 *  - it never checks in for the owner, never opens claims and never touches
 *    the chain: its only effect is one Telegram message;
 *  - the model sees numbers and booleans only (LivenessInput in groq.ts);
 *  - without a model, or if the model fails or answers out of shape, a fixed
 *    rule decides instead;
 *  - every decision, remind or wait, goes into the hash-chained action log,
 *    whose head is anchored on-chain every six hours at most; its record (inputs, action,
 *    reason) is published with the log at GET /api/agent/log, so anyone can
 *    hash it and check it against the chain.
 *  - what it remembers per estate is kept in the store across restarts.
 */
import { createHash } from "node:crypto";
import type { AccountAddress } from "@concordium/web-sdk";
import type { EstateRef } from "./claims.js";
import type { EstateView } from "./contract.js";
import type { LivenessInput, LivenessOutput } from "./groq.js";
import type { ActionEntry } from "./heirChat.js";
import { onChainEvidence } from "./openDecision.js";

export interface LivenessDeps {
  /** The owner account's next nonce: it moves whenever the owner signs a transaction. */
  ownerNonce(owner: AccountAddress.Type): Promise<bigint>;
  model?: { name: string; liveness(input: LivenessInput): Promise<LivenessOutput> };
  logAction(e: ActionEntry): void;
  log(line: string): void;
  now(): number;
  /** Where the watch keeps what it remembers about each estate, so a restart loses nothing. */
  loadMemory?(estate: EstateRef): string | undefined;
  saveMemory?(estate: EstateRef, memory: string): void;
  /** The baseline the open-or-grace decision noted for this check-in, if it has one, so both agents measure from the same point. */
  sharedBaseline?(estate: EstateRef, checkinAt: number): { nonce: bigint; at: number | undefined } | undefined;
}

export interface LivenessDecision {
  action: "remind" | "wait";
  reason: string;
  wording: "model" | "rule";
  input: LivenessInput;
}

/** The judged window opens once this much of the period has passed. */
export const FIRST_LOOK = 0.25;
/** It closes when a fifth is left: from there the fixed reminder takes over. */
export const RULE_TAKES_OVER = 0.8;
/** Looks again at most every tenth of the period, and never more often than this. */
export const MIN_LOOK_EVERY_MS = 30_000;

interface Memory {
  checkinAt: number;
  baselineNonce?: bigint;
  /** When the baseline nonce was read. */
  baselineAt?: number;
  activitySeenAt?: number;
  lastLookAt?: number;
  reminded: boolean;
  history: number[];
}

/** The fallback when there is no model: remind past half the period unless the owner has been signing on-chain. */
export function ruleDecision(input: LivenessInput): LivenessOutput {
  if (input.elapsedFraction < 0.5) return { action: "wait", reason: "Less than half of the period has passed." };
  if (input.ownerSignedOnChainSinceCheckin) return { action: "wait", reason: "The owner has signed on-chain since checking in, so they are active." };
  return { action: "remind", reason: "Half of the period has passed with no sign of the owner on-chain." };
}

const key = (e: EstateRef) => `${e.index},${e.subindex}`;
const round = (n: number, d = 3) => Math.round(n * 10 ** d) / 10 ** d;

export class LivenessWatch {
  private readonly memory = new Map<string, Memory>();

  constructor(private readonly d: LivenessDeps) {}

  private recall(estate: EstateRef): Memory | undefined {
    const cached = this.memory.get(key(estate));
    if (cached) return cached;
    const saved = this.d.loadMemory?.(estate);
    if (!saved) return undefined;
    try {
      const j = JSON.parse(saved) as Omit<Memory, "baselineNonce"> & { baselineNonce?: string };
      const { baselineNonce, ...rest } = j;
      const m: Memory = baselineNonce === undefined ? rest : { ...rest, baselineNonce: BigInt(baselineNonce) };
      this.memory.set(key(estate), m);
      return m;
    } catch {
      return undefined;
    }
  }

  private keep(estate: EstateRef, m: Memory): void {
    this.memory.set(key(estate), m);
    this.d.saveMemory?.(estate, JSON.stringify({ ...m, baselineNonce: m.baselineNonce?.toString() }));
  }

  /**
   * Looks at one owner's current period. Returns a decision when it looked
   * (remind or wait, already logged), or undefined when this is not the
   * moment to look. Call it on every notification pass.
   */
  async look(estate: EstateRef, view: EstateView): Promise<LivenessDecision | undefined> {
    if (view.status.kind !== "Active") return undefined;
    const now = this.d.now();
    const interval = Number(view.checkinIntervalMs);
    const checkinAt = view.lastCheckin.getTime();
    const deadline = checkinAt + interval;
    const elapsed = (now - checkinAt) / interval;

    let m = this.recall(estate);
    if (!m || m.checkinAt !== checkinAt) {
      const history = m ? [...m.history, Math.min(2, Math.max(0, (checkinAt - m.checkinAt) / interval))].slice(-5) : [];
      m = { checkinAt, reminded: false, history };
      this.keep(estate, m);
    }
    if (m.baselineNonce === undefined) {
      try {
        const shared = this.d.sharedBaseline?.(estate, checkinAt);
        if (shared) {
          m.baselineNonce = shared.nonce;
          if (shared.at !== undefined) m.baselineAt = shared.at;
        } else {
          m.baselineNonce = await this.d.ownerNonce(view.owner);
          m.baselineAt = now;
        }
      } catch {
        return undefined;
      }
      this.keep(estate, m);
    }
    if (m.reminded || elapsed < FIRST_LOOK || elapsed >= RULE_TAKES_OVER) return undefined;
    if (m.lastLookAt !== undefined && now - m.lastLookAt < Math.max(MIN_LOOK_EVERY_MS, interval / 10)) return undefined;
    m.lastLookAt = now;

    let observedNonce: string | null = null;
    try {
      const n = await this.d.ownerNonce(view.owner);
      observedNonce = String(n);
      if (n > m.baselineNonce && m.activitySeenAt === undefined) m.activitySeenAt = now;
    } catch {
      // Without a fresh read, the last thing seen stands.
    }

    const input: LivenessInput = {
      task: "liveness",
      intervalMinutes: round(interval / 60_000, 2),
      elapsedFraction: round(Math.min(1, elapsed)),
      minutesLeft: round(Math.max(0, deadline - now) / 60_000, 2),
      ownerSignedOnChainSinceCheckin: m.activitySeenAt !== undefined,
      minutesSinceOwnerOnChain: m.activitySeenAt === undefined ? null : round((now - m.activitySeenAt) / 60_000, 2),
      pastCheckinFractions: m.history.map((h) => round(h)),
    };

    let out: LivenessOutput = ruleDecision(input);
    let wording: "model" | "rule" = "rule";
    if (this.d.model) {
      try {
        out = await this.d.model.liveness(input);
        wording = "model";
      } catch (e) {
        this.d.log(`liveness <${key(estate)}>: the model failed, the rule decides: ${(e as Error).message}`);
      }
    }
    if (out.action === "remind") m.reminded = true;
    this.keep(estate, m);

    const evidence = onChainEvidence(view, String(m.baselineNonce), m.baselineAt, observedNonce);
    const record = JSON.stringify({ contract: key(estate), deadline: new Date(deadline).toISOString(), input, evidence, action: out.action, reason: out.reason, wording, model: wording === "model" ? this.d.model!.name : null });
    this.d.logAction({ estate, action: "liveness-decision", outputHash: createHash("sha256").update(record).digest("hex"), wording, model: wording === "model" ? this.d.model!.name : null, at: now, detail: record });
    this.d.log(`liveness <${key(estate)}>: ${out.action} (${wording}, ${Math.round(elapsed * 100)}% of the period): ${out.reason}`);
    return { action: out.action, reason: out.reason, wording, input };
  }
}
