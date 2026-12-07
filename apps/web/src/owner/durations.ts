/**
 * Check-in and waiting period choices for the setup: a few presets, demo
 * presets on testnet only, and a number plus unit behind "Custom".
 */
export const UNIT_MS = { minutes: 60_000n, hours: 3_600_000n, days: 86_400_000n } as const;
export type DurationUnit = keyof typeof UNIT_MS;

const DAY = UNIT_MS.days;

export interface Preset {
  id: string;
  ms: bigint;
  /** Shown on testnet only. */
  demo?: boolean;
}

export const CHECKIN_PRESETS: readonly Preset[] = [
  { id: "month", ms: 30n * DAY },
  { id: "quarter", ms: 90n * DAY },
  { id: "half", ms: 180n * DAY },
  { id: "demo", ms: 3n * UNIT_MS.minutes, demo: true },
];

export const WAITING_PRESETS: readonly Preset[] = [
  { id: "week", ms: 7n * DAY },
  { id: "fortnight", ms: 14n * DAY },
  { id: "month", ms: 30n * DAY },
  { id: "demo", ms: 2n * UNIT_MS.minutes, demo: true },
];

/** The presets offered on this network: demo ones only on testnet. */
export const presetsFor = (presets: readonly Preset[], network: string | undefined): Preset[] => presets.filter((p) => !p.demo || network === "testnet");

export type DurationChoice = { kind: "preset"; id: string } | { kind: "custom"; value: string; unit: DurationUnit };

export class DurationError extends Error {
  constructor() {
    super("whole-number");
    this.name = "DurationError";
  }
}

export function customMs(value: string, unit: DurationUnit): bigint {
  if (!/^\d{1,6}$/.test(value) || Number(value) < 1) throw new DurationError();
  return BigInt(value) * UNIT_MS[unit];
}

/** The chosen duration in milliseconds; throws DurationError for a custom value that is not a whole number of 1 or more. */
export function choiceMs(choice: DurationChoice, presets: readonly Preset[]): bigint {
  if (choice.kind === "custom") return customMs(choice.value, choice.unit);
  const p = presets.find((x) => x.id === choice.id);
  if (!p) throw new DurationError();
  return p.ms;
}

/** One-tap check-ins in a row before the wallet is needed: a fixed default, changeable under Advanced. */
export const DEFAULT_ONE_TAP = 3;
export const ONE_TAP_MIN = 1;
export const ONE_TAP_MAX = 12;
export const validOneTap = (n: number) => Number.isInteger(n) && n >= ONE_TAP_MIN && n <= ONE_TAP_MAX;
