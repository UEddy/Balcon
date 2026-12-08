import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/http.js";
import { Store } from "../src/store.js";
import { checkLog } from "../src/verifyLog.js";

const E = { index: 13334n, subindex: 0n };
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

function filled() {
  const s = new Store(":memory:");
  s.logAction({ estate: E, itemId: 0, action: "heir-chat", outputHash: "ab".repeat(32), wording: "model", model: "m", at: 1_000 });
  const detail = JSON.stringify({ contract: "13334,0", action: "wait", reason: "Early in the period." });
  s.logAction({ estate: E, action: "liveness-decision", outputHash: sha(detail), wording: "model", model: "m", at: 2_000, detail });
  const head = s.logAction({ action: "sponsor-top-up", outputHash: "cd".repeat(32), wording: "rule", model: null, at: 3_000 });
  s.setLogAnchor({ day: "2026-12-08", seq: 3, chainHash: head, txHash: "ef".repeat(32), at: 4_000 });
  return { s, head, detail };
}

describe("public action log", () => {
  it("serves each row's exact record, so the chain and the anchor can be rebuilt", () => {
    const { s, head, detail } = filled();
    const entries = s.agentLogEntries(1, 500);
    expect(entries.map((e) => e.seq)).toEqual([1, 2, 3]);
    expect(entries[1]!.detail).toBe(detail);
    expect(entries[0]!.detail).toBeNull();
    expect(JSON.parse(entries[0]!.record)).toEqual({ action: "heir-chat", contract: "13334,0", item: 0, output: "ab".repeat(32), wording: "model", model: "m", at: "1970-01-01T00:00:01.000Z" });
    // The records served are the ones hashed when written.
    expect(entries.map((e) => e.recordHash)).toEqual(s.agentLog().map((r) => r.recordHash));
    expect(checkLog(entries, s.logAnchors())).toEqual({ ok: true, rows: 3, head, decisions: 1 });
  });

  it("finds a changed record, a changed detail, a missing row and an anchor the log never reached", () => {
    const { s } = filled();
    const entries = s.agentLogEntries(1, 500);
    const anchors = s.logAnchors();
    expect(checkLog(entries.map((e, i) => (i === 0 ? { ...e, record: e.record.replace("heir-chat", "paperwork") } : e)), anchors)).toMatchObject({ ok: false, seq: 1 });
    expect(checkLog(entries.map((e, i) => (i === 1 ? { ...e, detail: e.detail!.replace("wait", "remind") } : e)), anchors)).toMatchObject({ ok: false, seq: 2 });
    expect(checkLog([entries[0]!, entries[2]!], anchors)).toMatchObject({ ok: false, seq: 3, problem: "a row is missing before this one" });
    expect(checkLog(entries, [{ ...anchors[0]!, chainHash: "00".repeat(32) }])).toMatchObject({ ok: false, seq: 3 });
  });

  it("is served over HTTP in pages", async () => {
    const { s } = filled();
    const app = createApp({ agentLog: { entries: (f: number, l: number) => s.agentLogEntries(f, l), anchors: () => s.logAnchors() }, log: () => {} } as never);
    const server = app.listen(0);
    try {
      const port = (server.address() as { port: number }).port;
      const page = (await (await fetch(`http://127.0.0.1:${port}/api/agent/log?from=2&limit=1`)).json()) as { genesis: string; entries: { seq: number }[]; next: number | null };
      expect(page.genesis).toBe("00".repeat(32));
      expect(page.entries.map((e) => e.seq)).toEqual([2]);
      expect(page.next).toBe(3);
      const last = (await (await fetch(`http://127.0.0.1:${port}/api/agent/log?from=3`)).json()) as { next: number | null };
      expect(last.next).toBeNull();
      expect((await fetch(`http://127.0.0.1:${port}/api/agent/log?from=0`)).status).toBe(400);
      expect((await fetch(`http://127.0.0.1:${port}/api/agent/log?limit=501`)).status).toBe(400);
      const anchors = (await (await fetch(`http://127.0.0.1:${port}/api/agent/log/anchors`)).json()) as { anchors: { seq: number }[] };
      expect(anchors.anchors.map((a) => a.seq)).toEqual([3]);
    } finally {
      server.close();
    }
  });
});
