/**
 * Agent task (d): the liveness watch as the owner dashboard shows it (the
 * backend also sends Telegram reminders to owners who link it). Pure: from the chain's view and the time, it
 * says how urgent the next check-in is and what the owner should do.
 */

export interface LivenessInputs {
  status: string;
  lastCheckinMs: number;
  checkinIntervalMs: number;
  challengePeriodMs: number;
  /** Unreleased items with an attestation: when each was attested. */
  attestedAtMs: number[];
  heartbeatKeySet: boolean;
  streak: number;
  maxStreak: number;
  now: number;
}

export type Liveness =
  | { level: "none" }
  | { level: "ok"; deadlineMs: number; leftMs: number }
  | { level: "soon" | "urgent"; deadlineMs: number; leftMs: number; walletOnly: boolean }
  | { level: "overdue"; deadlineMs: number }
  | { level: "claims-open"; claimed: number; firstHandoverMs: number | undefined };

/** Warn once a quarter of the interval is left; urgent at a tenth. */
export const SOON_FRACTION = 0.25;
export const URGENT_FRACTION = 0.1;

export function liveness(i: LivenessInputs): Liveness {
  if (i.status === "Challenge") {
    const claimed = i.attestedAtMs.length;
    const firstHandoverMs = claimed ? Math.min(...i.attestedAtMs) + i.challengePeriodMs : undefined;
    return { level: "claims-open", claimed, firstHandoverMs };
  }
  if (i.status !== "Active") return { level: "none" };
  const deadlineMs = i.lastCheckinMs + i.checkinIntervalMs;
  const leftMs = deadlineMs - i.now;
  // The contract refuses heartbeats once the deadline has passed (CheckinOverdue).
  if (leftMs < 0) return { level: "overdue", deadlineMs };
  const walletOnly = !i.heartbeatKeySet || i.streak >= i.maxStreak;
  if (leftMs <= i.checkinIntervalMs * URGENT_FRACTION) return { level: "urgent", deadlineMs, leftMs, walletOnly };
  if (leftMs <= i.checkinIntervalMs * SOON_FRACTION) return { level: "soon", deadlineMs, leftMs, walletOnly };
  return { level: "ok", deadlineMs, leftMs };
}

/** A rough, readable span: "3 days", "1 hour", "5 minutes", "less than a minute". */
export function formatSpan(ms: number): string {
  const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "less than a minute";
  if (minutes < 120) return unit(minutes, "minute");
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return unit(hours, "hour");
  return unit(Math.floor(hours / 24), "day");
}
