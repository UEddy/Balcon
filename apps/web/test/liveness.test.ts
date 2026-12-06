import { describe, expect, it } from "vitest";
import { formatSpan, liveness, type LivenessInputs } from "../src/heartbeat/liveness";

const HOUR = 3_600_000;
const base: LivenessInputs = {
  status: "Active",
  lastCheckinMs: 0,
  checkinIntervalMs: 100 * HOUR,
  challengePeriodMs: 10 * HOUR,
  attestedAtMs: [],
  heartbeatKeySet: true,
  streak: 0,
  maxStreak: 2,
  now: 0,
};

describe("liveness watch", () => {
  it("stays quiet until a quarter of the interval is left", () => {
    expect(liveness({ ...base, now: 74 * HOUR })).toEqual({ level: "ok", deadlineMs: 100 * HOUR, leftMs: 26 * HOUR });
    expect(liveness({ ...base, now: 75 * HOUR })).toEqual({ level: "soon", deadlineMs: 100 * HOUR, leftMs: 25 * HOUR, walletOnly: false });
  });

  it("turns urgent at a tenth, and overdue once the deadline has passed", () => {
    expect(liveness({ ...base, now: 90 * HOUR })).toMatchObject({ level: "urgent", leftMs: 10 * HOUR });
    expect(liveness({ ...base, now: 100 * HOUR })).toMatchObject({ level: "urgent", leftMs: 0 });
    expect(liveness({ ...base, now: 100 * HOUR + 1 })).toEqual({ level: "overdue", deadlineMs: 100 * HOUR });
  });

  it("says when only a wallet check-in will do", () => {
    expect(liveness({ ...base, now: 95 * HOUR, streak: 2 })).toMatchObject({ level: "urgent", walletOnly: true });
    expect(liveness({ ...base, now: 95 * HOUR, heartbeatKeySet: false })).toMatchObject({ walletOnly: true });
    expect(liveness({ ...base, now: 95 * HOUR, streak: 1 })).toMatchObject({ walletOnly: false });
  });

  it("reports open claims with the first handover time", () => {
    expect(liveness({ ...base, status: "Challenge" })).toEqual({ level: "claims-open", claimed: 0, firstHandoverMs: undefined });
    expect(liveness({ ...base, status: "Challenge", attestedAtMs: [5 * HOUR, 3 * HOUR] })).toEqual({ level: "claims-open", claimed: 2, firstHandoverMs: 13 * HOUR });
  });

  it("says nothing once everything is handed over", () => {
    expect(liveness({ ...base, status: "Settled", now: 500 * HOUR })).toEqual({ level: "none" });
  });

  it("works for the demo's three-minute interval", () => {
    const demo = { ...base, checkinIntervalMs: 180_000 };
    expect(liveness({ ...demo, now: 130_000 }).level).toBe("ok");
    expect(liveness({ ...demo, now: 135_000 }).level).toBe("soon");
    expect(liveness({ ...demo, now: 162_000 }).level).toBe("urgent");
  });

  it("formats spans in words", () => {
    expect(formatSpan(30_000)).toBe("less than a minute");
    expect(formatSpan(60_000)).toBe("1 minute");
    expect(formatSpan(119 * 60_000)).toBe("119 minutes");
    expect(formatSpan(5 * HOUR)).toBe("5 hours");
    expect(formatSpan(72 * HOUR)).toBe("3 days");
  });
});
