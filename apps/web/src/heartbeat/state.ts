/**
 * What the check-in panel offers, from the chain's view and this device.
 * Pure, so every case is tested. The wallet check-in is always offered as
 * well, except once everything is handed over.
 */
export interface HeartbeatInputs {
  supported: boolean;
  loggedIn: boolean;
  status: string;
  /** Deadline passed: the contract refuses heartbeats (CheckinOverdue). */
  overdue: boolean;
  chainKeyHex: string | null;
  /** This device's public key for this estate, if it has one. */
  localKeyHex: string | undefined;
  streak: number;
  maxStreak: number;
}

export type HeartbeatState =
  | { kind: "unsupported" }
  | { kind: "not-active" }
  | { kind: "overdue" }
  | { kind: "not-set" }
  | { kind: "other-device" }
  | { kind: "login-needed" }
  | { kind: "cap-reached" }
  | { kind: "ready"; left: number; lastBeforeCap: boolean };

export function heartbeatState(i: HeartbeatInputs): HeartbeatState {
  if (!i.supported) return { kind: "unsupported" };
  if (i.status !== "Active") return { kind: "not-active" };
  if (i.overdue) return { kind: "overdue" };
  if (!i.chainKeyHex) return { kind: "not-set" };
  if (i.chainKeyHex !== i.localKeyHex) return { kind: "other-device" };
  if (!i.loggedIn) return { kind: "login-needed" };
  const left = i.maxStreak - i.streak;
  if (left <= 0) return { kind: "cap-reached" };
  // Warn one heartbeat before the cap: the next tap is the last one allowed.
  return { kind: "ready", left, lastBeforeCap: left === 1 };
}
