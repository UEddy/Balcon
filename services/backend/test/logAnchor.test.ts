import { describe, expect, it } from "vitest";
import { anchorLogHead, type LogAnchorDeps } from "../src/logAnchor.js";
import { MemorySpendLedger, SpendCap } from "../src/spendCap.js";
import { Store } from "../src/store.js";

const DAY = Date.UTC(2028, 0, 10, 12);

function setup(capMicroCcd = 1_000_000n) {
  const store = new Store(":memory:");
  const ledger = new MemorySpendLedger();
  let now = DAY;
  const sent: Uint8Array[] = [];
  const logs: string[] = [];
  const cap = new SpendCap(ledger, capMicroCcd, (l) => logs.push(l), () => now);
  const deps: LogAnchorDeps = {
    head: () => store.agentLogHead(),
    last: () => store.lastLogAnchor(),
    anchor: async (hash, reserve) => {
      reserve(400_000n);
      sent.push(hash);
      return "77".repeat(32);
    },
    reserve: (fee, what) => cap.reserve(fee, what),
    record: (a) => store.setLogAnchor(a),
    now: () => now,
    log: (l) => logs.push(l),
  };
  const entry = () =>
    store.logAction({ estate: { index: 1n, subindex: 0n }, itemId: 0, action: "heir-chat", outputHash: "ab".repeat(32), wording: "template", model: null, at: now });
  return { store, deps, sent, logs, entry, ledger, setNow: (t: number) => (now = t) };
}

describe("anchor of the agent log head", () => {
  it("anchors the head at most once a six-hour slot, only when it changed", async () => {
    const t = setup();
    expect(await anchorLogHead(t.deps)).toBe("empty");
    const head = t.entry();
    expect(await anchorLogHead(t.deps)).toBe("anchored");
    expect(Buffer.from(t.sent[0]!).toString("hex")).toBe(head);
    expect(t.store.lastLogAnchor()).toMatchObject({ chainHash: head, txHash: "77".repeat(32), seq: 1 });
    expect(await anchorLogHead(t.deps)).toBe("unchanged");
    t.entry();
    expect(await anchorLogHead(t.deps)).toBe("done-today");
    t.setNow(DAY + 6 * 3_600_000);
    expect(await anchorLogHead(t.deps)).toBe("anchored");
    expect(t.sent).toHaveLength(2);
    expect(t.store.logAnchors().map((a) => a.day)).toHaveLength(2);
  });

  it("counts against the sponsor daily cap and sends nothing once it is spent", async () => {
    const t = setup(500_000n);
    t.ledger.add(new Date(DAY).toISOString().slice(0, 10), 200_000n, 500_000n);
    t.entry();
    expect(await anchorLogHead(t.deps)).toBe("refused");
    expect(t.sent).toHaveLength(0);
    expect(t.store.lastLogAnchor()).toBeUndefined();
    expect(t.logs.some((l) => l.includes("daily cap reached"))).toBe(true);
  });
});
