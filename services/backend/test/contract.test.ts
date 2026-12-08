import { describe, expect, it } from "vitest";
import { AccountAddress } from "@concordium/web-sdk";
import { attestClaimParameter, decodeView, heartbeatParameter, parseDurationMs, releaseParameter } from "../src/contract.js";

const u64 = (n: bigint) => { const x = Buffer.alloc(8); x.writeBigUInt64LE(n); return x; };
const u32 = (n: number) => { const x = Buffer.alloc(4); x.writeUInt32LE(n); return x; };
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");

/** ViewState bytes laid out exactly as the contract serializes them. */
function viewBytes(): Uint8Array {
  return new Uint8Array(Buffer.concat([
    Buffer.alloc(32, 1), Buffer.alloc(32, 2),          // owner, executor
    u64(90_061_005n), u64(120_000n),                   // checkin_interval, challenge_period
    u64(1_765_000_000_000n),                           // last_checkin
    Buffer.from([1]), u64(1_765_000_300_000n),         // status Challenge{since}
    u32(2),                                            // items map length
    u32(0), Buffer.from([0]), u64(5_000_000n), Buffer.alloc(32, 0xaa), Buffer.alloc(32, 0xbb),
    Buffer.from([1]), Buffer.alloc(32, 3), Buffer.alloc(32, 0xcc), u64(1_765_000_400_000n), Buffer.from([0]),
    u32(1), Buffer.from([1]), u64(0n), Buffer.alloc(32, 0xdd), Buffer.alloc(32, 0xee), Buffer.from([0]), Buffer.from([1]),
    Buffer.from([0]), u64(4n), u32(1), u32(2),         // heartbeat key None, nonce, streak, max
  ]));
}

describe("contract encoding", () => {
  it("encodes attestClaim as u32 id, heir address, 32-byte anchor", () => {
    const heir = AccountAddress.fromBuffer(new Uint8Array(32).fill(9).buffer);
    const p = attestClaimParameter(3, heir, new Uint8Array(32).fill(0xab));
    expect(hex(new Uint8Array(p.buffer))).toBe("03000000" + "09".repeat(32) + "ab".repeat(32));
  });

  it("encodes release as a u32 item id", () => {
    expect(hex(new Uint8Array(releaseParameter(7).buffer))).toBe("07000000");
  });

  it("encodes heartbeatCheckIn as u64 nonce, u64 expiry millis, 64-byte signature", () => {
    const p = heartbeatParameter(5n, 1_765_000_123_456n, new Uint8Array(64).fill(0x11));
    expect(hex(new Uint8Array(p.buffer))).toBe(hex(u64(5n)) + hex(u64(1_765_000_123_456n)) + "11".repeat(64));
  });

  it("refuses an anchor that is not 32 bytes", () => {
    const heir = AccountAddress.fromBuffer(new Uint8Array(32).fill(9).buffer);
    expect(() => attestClaimParameter(0, heir, new Uint8Array(31))).toThrow();
  });

  it("decodes the view return value", () => {
    const v = decodeView(viewBytes());
    expect(AccountAddress.equals(v.owner, AccountAddress.fromBuffer(new Uint8Array(32).fill(1).buffer))).toBe(true);
    expect(v.checkinIntervalMs).toBe(90_061_005n);
    expect(v.challengePeriodMs).toBe(120_000n);
    expect(v.status).toEqual({ kind: "Challenge", since: new Date(1_765_000_300_000) });
    expect(v.items).toHaveLength(2);
    const [a, b] = v.items;
    expect(a).toMatchObject({ id: 0, kind: "Ccd", amountMicroCcd: 5_000_000n, released: false });
    expect(hex(a!.nomineeCommitment)).toBe("aa".repeat(32));
    expect(a!.attestation?.at).toEqual(new Date(1_765_000_400_000));
    expect(hex(a!.attestation!.proofAnchor)).toBe("cc".repeat(32));
    expect(b).toMatchObject({ id: 1, kind: "OffChain", amountMicroCcd: 0n, released: true, attestation: undefined });
    expect(v).toMatchObject({ heartbeatKey: undefined, heartbeatNonce: 4n, heartbeatStreak: 1, maxHeartbeatStreak: 2 });
  });

  it("reads the backup executor from the current module's view, and views of the first module without it", () => {
    expect(decodeView(viewBytes()).backupExecutor).toBeUndefined();
    expect(decodeView(viewBytes()).executorSeen).toBeUndefined();
    const none = decodeView(new Uint8Array(Buffer.concat([viewBytes(), Buffer.from([0]), u64(1_765_000_500_000n)])));
    expect(none.backupExecutor).toBeNull();
    expect(none.executorSeen).toEqual(new Date(1_765_000_500_000));
    expect(none.heartbeatNonce).toBe(4n);
    const some = decodeView(new Uint8Array(Buffer.concat([viewBytes(), Buffer.from([1]), Buffer.alloc(32, 6), u64(1_765_000_500_000n)])));
    expect(some.backupExecutor && AccountAddress.equals(some.backupExecutor, AccountAddress.fromBuffer(new Uint8Array(32).fill(6).buffer))).toBe(true);
    expect(some.items).toHaveLength(2);
  });

  it("parses schema durations", () => {
    expect(parseDurationMs("1d 1h 1m 1s 5ms")).toBe(90_061_005n);
    expect(() => parseDurationMs("1 week")).toThrow();
  });
});
