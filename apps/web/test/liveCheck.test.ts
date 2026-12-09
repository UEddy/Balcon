import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { CCDSCAN_API, checkEvidence, contractState, stateFromEvents, agentTxs, checkAgentTx, ruleAction, checkAnchors, checkBadge, checkLog, decisions, type LogAnchor, type LogEntry } from "../src/judges/liveCheck";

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

describe("the agent's own contract calls", () => {
  const EXEC = "4rEDDR5GGbEbZu5x4PcW6ZYrHtK7rCB5mXLqRpaQeVHWHwQhSU";
  const tx = "3f".repeat(32);
  const entries: LogEntry[] = [
    { seq: 1, record: JSON.stringify({ action: "open-claims" }), recordHash: "", chainHash: "", detail: null },
    { seq: 2, record: JSON.stringify({ action: "open-claims" }), recordHash: "", chainHash: "", detail: JSON.stringify({ openClaims: "<13350,0>", deadline: 1, tx }) },
  ];
  const answer = (body: object) => async () => new Response(JSON.stringify(body), { status: 200 });
  const good = { status: "finalized", outcome: "success", sender: EXEC, trace: [{ type: "updated", address: { index: 13350, subindex: 0 }, receiveName: "balcon_estate.openChallenge" }] };

  it("reads the transaction from rows that publish it, skipping older rows that do not", () => {
    expect(agentTxs(entries)).toEqual([{ seq: 2, kind: "open-claims", contract: 13350, tx }]);
  });

  it("passes only a finalized call of that entrypoint on that contract by Balcon's executor", async () => {
    const [t] = agentTxs(entries);
    expect(await checkAgentTx(answer(good), t!, EXEC)).toBe(true);
    expect(await checkAgentTx(answer({ ...good, sender: "someone else" }), t!, EXEC)).toBe(false);
    expect(await checkAgentTx(answer({ ...good, trace: [{ ...good.trace[0], address: { index: 1 } }] }), t!, EXEC)).toBe(false);
    expect(await checkAgentTx(answer({ ...good, outcome: "reject" }), t!, EXEC)).toBe(false);
  });
});

describe("what the fixed rule would have done", () => {
  it("matches the backend's rules on the inputs of real log rows", () => {
    // Row 28: half the period gone, the owner signed on-chain: the rule waits, the model reminded.
    expect(ruleAction("liveness", { elapsedFraction: 0.5, ownerSignedOnChainSinceCheckin: true })).toBe("wait");
    // Row 21: 80% gone, no sign: both remind.
    expect(ruleAction("liveness", { elapsedFraction: 0.8, ownerSignedOnChainSinceCheckin: false })).toBe("remind");
    expect(ruleAction("liveness", { elapsedFraction: 0.25, ownerSignedOnChainSinceCheckin: false })).toBe("wait");
    // Row 33: no on-chain sign: the rule opens, the model gave grace.
    expect(ruleAction("open-or-grace", { ownerSignedOnChainSinceCheckin: false, graceMinutesLeft: 1.89 })).toBe("open");
    // Row 29: signed, grace left: both grace.
    expect(ruleAction("open-or-grace", { ownerSignedOnChainSinceCheckin: true, graceMinutesLeft: 2.66 })).toBe("grace");
    expect(ruleAction("open-or-grace", { ownerSignedOnChainSinceCheckin: true, graceMinutesLeft: 0 })).toBe("open");
    expect(ruleAction("liveness", {})).toBeUndefined();
  });
});


describe("contract state from the chain", () => {
  it("follows the contract's rules: a check-in voids unreleased attestations, a release keeps its own", () => {
    const s = stateFromEvents(1, [
      { ItemAdded: { id: 0 } },
      { ItemAdded: { id: 1 } },
      { ChallengeOpened: {} },
      { ClaimAttested: { id: 0 } },
      { Released: { id: 0 } },
      { ClaimAttested: { id: 1 } },
      { CheckedIn: {} },
    ]);
    expect(s).toEqual({ index: 1, status: "Active", items: 2, released: 1, attested: 1 });
  });

  it("reads every page oldest first and says whether Balcon's API agrees", async () => {
    const page = (nodes: string[][], total: number) => ({ data: { contract: { contractEvents: { totalCount: total, items: nodes.map((n) => ({ event: { events: { nodes: n } } })) } } } });
    const ev = (o: object) => JSON.stringify(o);
    const fetchFn = async (url: string, init?: { body?: string }) => {
      if (url === CCDSCAN_API) {
        const skip = Number(/skip: (\d+)/.exec(init!.body!)![1]);
        // Newest first, as CCDScan lists them.
        const json = skip === 0 ? page([[ev({ Settled: {} })], [ev({ Released: { id: 0 } })]], 101) : page([[ev({ ItemAdded: { id: 0 } }), ev({ ChallengeOpened: {} })]], 101);
        return { ok: true, status: 200, json: async () => json };
      }
      return { ok: true, status: 200, json: async () => ({ status: { kind: "Settled" }, items: [{ released: true, attestation: null }] }) };
    };
    const s = await contractState(fetchFn, 7);
    expect(s).toEqual({ index: 7, status: "Settled", items: 1, released: 1, attested: 0, balconAgrees: true });
  });
});

describe("a decision's on-chain input, against the owner's transactions", () => {
  const d = (signed: boolean) => ({
    seq: 41,
    contract: "1,0",
    kind: "open-or-grace" as const,
    action: "grace",
    reason: "r",
    model: null,
    at: "2026-12-09T10:00:00.000Z",
    signed,
    evidence: { owner: "3abc", checkinAt: "2026-12-09T09:00:00.000Z", baselineNonce: "5", baselineAt: "2026-12-09T09:10:00.000Z", observedNonce: "6" },
  });
  const t = (iso: string, type = "self") => ({ id: 1, blockTime: Date.parse(iso) / 1000, origin: { type } });
  const fetchFn = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      // Newest first: after the decision (not counted), a received transfer (not signed by the owner), one the owner signed,
      // one signed before Balcon's baseline (already in it), the check-in itself.
      transactions: [t("2026-12-09T10:30:00Z"), t("2026-12-09T09:40:00Z", "account"), t("2026-12-09T09:30:00Z"), t("2026-12-09T09:05:00Z"), t("2026-12-09T09:00:00Z")],
    }),
  });
  it("counts only what the owner signed after Balcon's baseline and up to the decision", async () => {
    expect(await checkEvidence(fetchFn, d(true))).toEqual({ seq: 41, signedOnChain: 1, agrees: true });
    expect(await checkEvidence(fetchFn, d(false))).toEqual({ seq: 41, signedOnChain: 1, agrees: false });
  });
  it("skips decisions with no evidence recorded", async () => {
    const { evidence: _e, ...old } = d(true);
    expect(await checkEvidence(fetchFn, old)).toBeUndefined();
  });
});
