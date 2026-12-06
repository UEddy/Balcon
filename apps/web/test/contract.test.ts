import { describe, expect, it } from "vitest";
import { AccountAddress } from "@concordium/web-sdk";
import { editItemsParameterHex, initParameterHex, totalMicroCcd } from "../src/estate/contract";

const EXEC = AccountAddress.fromBuffer(new Uint8Array(32).fill(0xab).buffer);
const le = (n: bigint, bytes: number) => Array.from({ length: bytes }, (_, i) => Number((n >> BigInt(8 * i)) & 0xffn).toString(16).padStart(2, "0")).join("");

describe("contract parameters (browser)", () => {
  it("encodes InitParams as executor, two durations in ms and the streak cap", () => {
    const base = { executor: AccountAddress.toBase58(EXEC), checkinIntervalMs: 2_592_000_000n, challengePeriodMs: 120_000n, maxHeartbeatStreak: 3 };
    const head = "ab".repeat(32) + le(2_592_000_000n, 8) + le(120_000n, 8) + le(3n, 4);
    expect(initParameterHex({ ...base, heartbeatKeyHex: null })).toBe(head + "00");
    expect(initParameterHex({ ...base, heartbeatKeyHex: "cd".repeat(32) })).toBe(head + "01" + "cd".repeat(32));
  });

  it("encodes the whole map as one Vec<ItemOp> of Add ops", () => {
    const items = [
      { kind: "Ccd" as const, nomineeCommitmentHex: "01".repeat(32), sealedHashHex: "02".repeat(32), amountMicroCcd: 5_000_000n },
      { kind: "OffChain" as const, nomineeCommitmentHex: "03".repeat(32), sealedHashHex: "04".repeat(32), amountMicroCcd: 0n },
    ];
    const add = (kindTag: string, c: string, s: string, amount: bigint) => "00" + kindTag + c.repeat(32) + s.repeat(32) + le(amount, 8);
    expect(editItemsParameterHex(items)).toBe(le(2n, 4) + add("00", "01", "02", 5_000_000n) + add("01", "03", "04", 0n));
    expect(totalMicroCcd(items)).toBe(5_000_000n);
  });
});
