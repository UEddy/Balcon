import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { checkAnchors, checkBadge, checkLog, decisions, type LogAnchor, type LogEntry } from "../src/judges/liveCheck";

const sha = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");

function buildLog(): LogEntry[] {
  const out: LogEntry[] = [];
  let prev = "00".repeat(32);
  const rows: { record: object; detail?: object }[] = [
    { record: { action: "open-claims", contract: "13283,0" } },
    { record: { action: "open-decision", contract: "13346,0" }, detail: { contract: "13346,0", action: "grace", reason: "Signed on-chain.", model: "m" } },
    { record: { action: "liveness-decision", contract: "13349,0" }, detail: { contract: "13349,0", action: "remind", reason: "Nearly over.", model: "m" } },
  ];
  rows.forEach((r, i) => {
    const detail = r.detail ? JSON.stringify(r.detail) : null;
    const record = JSON.stringify({ ...r.record, output: detail ? sha(detail) : "ab".repeat(32) });
    const recordHash = sha(record);
    const chainHash = sha(Buffer.from(prev + recordHash, "hex"));
    out.push({ seq: i + 1, record, recordHash, chainHash, detail });
    prev = chainHash;
  });
  return out;
}

const json = (body: unknown, ok = true) => async () => ({ ok, status: ok ? 200 : 500, json: async () => body });

describe("Check it live: the log, rebuilt in the browser", () => {
  it("accepts an intact log and its anchors, counting the decision records", async () => {
    const log = buildLog();
    const anchors: LogAnchor[] = [{ day: "2026-12-09", seq: 2, chainHash: log[1]!.chainHash, txHash: "aa".repeat(32) }];
    expect(await checkLog(log, anchors)).toEqual({ ok: true, rows: 3, head: log[2]!.chainHash, decisions: 2 });
  });

  it("names the row where a record, the chain or a decision record was changed", async () => {
    const log = buildLog();
    const edited = log.map((e) => (e.seq === 2 ? { ...e, detail: e.detail!.replace("grace", "open") } : e));
    expect(await checkLog(edited, [])).toMatchObject({ ok: false, seq: 2 });
    const reordered = [log[0]!, log[2]!];
    expect(await checkLog(reordered, [])).toMatchObject({ ok: false, seq: 3 });
    const badAnchor: LogAnchor[] = [{ day: "d", seq: 1, chainHash: "11".repeat(32), txHash: "aa".repeat(32) }];
    expect(await checkLog(log, badAnchor)).toMatchObject({ ok: false, seq: 1 });
  });

  it("lists the agent's decisions newest first", () => {
    expect(decisions(buildLog()).map((d) => [d.seq, d.kind, d.action])).toEqual([
      [3, "liveness", "remind"],
      [2, "open-or-grace", "grace"],
    ]);
  });
});

describe("Check it live: the chain and the registry", () => {
  it("an anchor passes only when the finalized transaction registers exactly the chain hash", async () => {
    const a: LogAnchor = { day: "d", seq: 1, chainHash: "12".repeat(32), txHash: "aa".repeat(32) };
    expect((await checkAnchors(json({ status: "finalized", outcome: "success", registeredData: "12".repeat(32) }), [a])).ok).toBe(true);
    expect((await checkAnchors(json({ status: "finalized", outcome: "success", registeredData: "13".repeat(32) }), [a])).ok).toBe(false);
    expect((await checkAnchors(json({}, false), [a])).failed).toEqual([a.txHash]);
  });

  it("the badge passes only when Concordium's check is valid with every check true", async () => {
    expect((await checkBadge(json({ badge_valid: true, issues: [], checks: { hash_matches_on_chain: true, badge_embedding: "extension" } }))).ok).toBe(true);
    expect(await checkBadge(json({ badge_valid: true, issues: [], checks: { hash_matches_on_chain: false } }))).toMatchObject({ ok: false, issues: ["hash_matches_on_chain"] });
  });
});
