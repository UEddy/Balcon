import { describe, expect, it } from "vitest";
import { AccountAddress } from "@concordium/web-sdk";
import type { EstateItem, EstateView } from "../src/contract.js";
import { Store } from "../src/store.js";
import { BOT_TEXT, LINK_TTL_MS, handleUpdate, notifyPass, ownerStage, pollOnce, telegramClient, telegramLink, tokenHash, type TelegramClient } from "../src/telegram.js";

const addr = (n: number) => AccountAddress.fromBuffer(new Uint8Array(32).fill(n).buffer);
const OWNER = addr(1);
const E = { index: 9200n, subindex: 0n };
const C0 = new Uint8Array(32).fill(0xa0);
const C1 = new Uint8Array(32).fill(0xa1);
const BACKUP = new Uint8Array(32).fill(0xb0);
const NOW = Date.UTC(2026, 11, 7, 12, 0, 0);
const DAY = 86_400_000;
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");

function fakeClient() {
  const calls: { method: string; params: Record<string, unknown> }[] = [];
  let fail = false;
  const client: TelegramClient = {
    async call<T>(method: string, params: Record<string, unknown>) {
      calls.push({ method, params });
      if (fail && method === "sendMessage") throw new Error("telegram sendMessage: Too Many Requests");
      return (method === "getUpdates" ? [] : true) as T;
    },
  };
  return { client, calls, failNext: (f: boolean) => (fail = f) };
}

function item(over: Partial<EstateItem>): EstateItem {
  return { id: 0, kind: "Ccd", amountMicroCcd: 5_000_000n, nomineeCommitment: C0, sealedHash: new Uint8Array(32), attestation: undefined, released: false, ...over };
}
function view(over: Partial<EstateView> = {}): EstateView {
  return {
    owner: OWNER,
    executor: addr(2),
    checkinIntervalMs: BigInt(30 * DAY),
    challengePeriodMs: BigInt(7 * DAY),
    lastCheckin: new Date(NOW - DAY),
    status: { kind: "Active" },
    items: [item({ id: 0 }), item({ id: 1, nomineeCommitment: C1 })],
    heartbeatKey: undefined,
    heartbeatNonce: 0n,
    heartbeatStreak: 0,
    maxHeartbeatStreak: 2,
    ...over,
  };
}

describe("telegram links", () => {
  const deps = (store: Store, over = {}) => ({
    botUsername: "BalconTestBot",
    estateOwner: async () => OWNER,
    knowsCommitment: (_e: unknown, c: Uint8Array) => hex(c) === hex(C0),
    putToken: (h: string, t: Parameters<Store["putTelegramToken"]>[1]) => store.putTelegramToken(h, t),
    limit: () => true,
    now: () => NOW,
    ...over,
  });

  it("makes a one-time deep link for a known heir; only the token's hash is stored", async () => {
    const store = new Store(":memory:");
    const r = await telegramLink(deps(store), AccountAddress.toBase58(OWNER), E, "heir", hex(C0));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const token = new URL(r.url).searchParams.get("start")!;
    expect(r.url.startsWith("https://t.me/BalconTestBot?start=")).toBe(true);
    expect(token).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
    expect(r.expiresAt).toBe(NOW + LINK_TTL_MS);
    expect(store.takeTelegramToken(token, NOW)).toBeUndefined();
    expect(store.takeTelegramToken(tokenHash(token), NOW)).toEqual({ role: "heir", estate: E, commitment: C0 });
    expect(store.takeTelegramToken(tokenHash(token), NOW)).toBeUndefined();
  });

  it("refuses when off, logged out, not the owner, or an unknown heir", async () => {
    const store = new Store(":memory:");
    const o = AccountAddress.toBase58(OWNER);
    expect(await telegramLink(deps(store, { botUsername: undefined }), o, E, "owner")).toEqual({ ok: false, reason: "telegram-off" });
    expect(await telegramLink(deps(store), undefined, E, "owner")).toEqual({ ok: false, reason: "not-logged-in" });
    expect(await telegramLink(deps(store), AccountAddress.toBase58(addr(3)), E, "owner")).toEqual({ ok: false, reason: "not-owner" });
    expect(await telegramLink(deps(store), o, E, "heir", hex(C1))).toEqual({ ok: false, reason: "unknown-heir" });
    expect((await telegramLink(deps(store), o, E, "owner")).ok).toBe(true);
  });
});

describe("telegram bot", () => {
  const bot = (store: Store, client: TelegramClient) => ({
    client,
    takeToken: (h: string, now: number) => store.takeTelegramToken(h, now),
    link: (slot: Parameters<Store["linkTelegramChat"]>[0], chat: string) => store.linkTelegramChat(slot, chat),
    unlink: (chat: string) => store.unlinkTelegramChat(chat),
    log: () => {},
    now: () => NOW,
  });
  const msg = (text: string, type = "private", id = 42) => ({ update_id: 1, message: { chat: { id, type }, text } });

  it("links a chat with /start and a token once, stores only the chat id, and /stop unlinks it", async () => {
    const store = new Store(":memory:");
    const { client, calls } = fakeClient();
    store.putTelegramToken(tokenHash("tok_1"), { role: "heir", estate: E, commitment: C0, expiresAt: NOW + 1 });
    await handleUpdate(bot(store, client), msg("/start tok_1"));
    expect(store.telegramChats({ role: "heir", estate: E, commitment: C0 })).toEqual(["42"]);
    await handleUpdate(bot(store, client), msg("/start tok_1", "private", 43));
    expect(store.telegramChats({ role: "heir", estate: E, commitment: C0 })).toEqual(["42"]);
    await handleUpdate(bot(store, client), msg("/stop"));
    expect(store.telegramChats({ role: "heir", estate: E, commitment: C0 })).toEqual([]);
    expect(calls.map((c) => c.params.text)).toEqual([BOT_TEXT.heirLinked, BOT_TEXT.badLink, BOT_TEXT.stopped]);
  });

  it("ignores groups and refuses expired tokens", async () => {
    const store = new Store(":memory:");
    const { client, calls } = fakeClient();
    store.putTelegramToken(tokenHash("tok_2"), { role: "owner", estate: E, expiresAt: NOW + 1 });
    await handleUpdate(bot(store, client), msg("/start tok_2", "group"));
    expect(calls).toEqual([]);
    store.putTelegramToken(tokenHash("tok_3"), { role: "owner", estate: E, expiresAt: NOW - 1 });
    await handleUpdate(bot(store, client), msg("/start tok_3"));
    await handleUpdate(bot(store, client), msg("/start"));
    expect(calls.map((c) => c.params.text)).toEqual([BOT_TEXT.badLink, BOT_TEXT.noLink]);
  });

  it("long polls from the last offset", async () => {
    const store = new Store(":memory:");
    const client: TelegramClient = { call: async <T,>() => [{ update_id: 7 }, { update_id: 9 }] as T };
    expect(await pollOnce(bot(store, client), 3)).toBe(10);
  });

  it("never puts the token in an error", async () => {
    const token = "123456:" + "A".repeat(35);
    const c = telegramClient(token, (async () => {
      throw new Error(`connect failed to https://api.telegram.org/bot${token}/getMe`);
    }) as typeof fetch);
    await expect(c.call("getMe", {})).rejects.toThrow("telegram getMe: network error");
    const c2 = telegramClient(token, (async () => new Response(JSON.stringify({ ok: false, description: "Unauthorized" }), { status: 401 })) as typeof fetch);
    await expect(c2.call("getMe", {})).rejects.toThrow("telegram getMe: Unauthorized");
  });
});

describe("telegram notifications", () => {
  function setup(v: EstateView, claimant = (_e: unknown, i: { nomineeCommitment: Uint8Array }) => i.nomineeCommitment as Uint8Array | undefined) {
    const store = new Store(":memory:");
    const fc = fakeClient();
    let now = NOW;
    let current = v;
    const deps = {
      client: fc.client,
      origin: "https://balcon.example",
      estates: () => store.telegramEstates(),
      isBalconEstate: async () => true,
      readEstate: async () => current,
      claimant,
      chats: (s: Parameters<Store["telegramChats"]>[0]) => store.telegramChats(s),
      mark: (k: string, at: number) => store.markTelegramSent(k, at),
      unmark: (k: string) => store.unmarkTelegramSent(k),
      log: () => {},
      now: () => now,
    };
    return { store, ...fc, deps, setView: (x: EstateView) => (current = x), setNow: (t: number) => (now = t) };
  }
  const open = view({ status: { kind: "Challenge", since: new Date(NOW - 60_000) }, lastCheckin: new Date(NOW - 40 * DAY) });

  it("tells each linked heir once, with no details, and Accept and Decline buttons", async () => {
    const t = setup(open);
    t.store.linkTelegramChat({ role: "heir", estate: E, commitment: C0 }, "42");
    expect(await notifyPass(t.deps)).toBe(1);
    expect(await notifyPass(t.deps)).toBe(0);
    const p = t.calls[0]!.params as { chat_id: string; text: string; reply_markup: { inline_keyboard: { text: string; url: string }[][] } };
    expect(p.chat_id).toBe("42");
    expect(p.text).toBe("Something was left to you. Open Balcon to receive it or to decline it.");
    expect(p.text).not.toMatch(/CCD|\d/);
    expect(p.reply_markup.inline_keyboard).toEqual([
      [
        { text: "Accept", url: "https://balcon.example/heir?v=9200&i=0" },
        { text: "Decline", url: "https://balcon.example/heir?v=9200&i=0&d=1" },
      ],
    ]);
  });

  it("skips valuables already claimed or handed over, and retries a message that failed", async () => {
    const t = setup(view({ ...open, items: [item({ id: 0, released: true }), item({ id: 1, nomineeCommitment: C1 })] }));
    t.store.linkTelegramChat({ role: "heir", estate: E, commitment: C0 }, "42");
    t.store.linkTelegramChat({ role: "heir", estate: E, commitment: C1 }, "43");
    t.failNext(true);
    expect(await notifyPass(t.deps)).toBe(0);
    t.failNext(false);
    expect(await notifyPass(t.deps)).toBe(1);
    expect(t.calls.at(-1)!.params.chat_id).toBe("43");
  });

  it("after a decline, tells the backup heir, with Accept only", async () => {
    const t = setup(open, (_e, i) => (hex(i.nomineeCommitment) === hex(C0) ? BACKUP : i.nomineeCommitment));
    t.store.linkTelegramChat({ role: "heir", estate: E, commitment: C0 }, "42");
    t.store.linkTelegramChat({ role: "heir", estate: E, commitment: BACKUP }, "50");
    await notifyPass(t.deps);
    expect(t.calls.map((c) => c.params.chat_id)).toEqual(["50"]);
    const p = t.calls[0]!.params as { text: string; reply_markup: { inline_keyboard: { text: string }[][] } };
    expect(p.text).toBe(BOT_TEXT.leftToYouFallback);
    expect(p.reply_markup.inline_keyboard[0]!.map((b) => b.text)).toEqual(["Accept"]);
  });

  it("warns the owner at most once per stage, only the current one", async () => {
    const t = setup(view());
    t.store.linkTelegramChat({ role: "owner", estate: E }, "7");
    expect(await notifyPass(t.deps)).toBe(0);
    t.setNow(NOW + 26 * DAY); // past both the half and the fifth marks: only the fifth is sent
    expect(await notifyPass(t.deps)).toBe(1);
    expect(await notifyPass(t.deps)).toBe(0);
    expect(t.calls[0]!.params.text).toBe(BOT_TEXT.warnFifth("2027-01-05 12:00 UTC"));
    t.setNow(NOW + 30 * DAY);
    expect(await notifyPass(t.deps)).toBe(1);
    expect(t.calls.at(-1)!.params.text).toBe(BOT_TEXT.warnMissed);
    t.setView(open);
    expect(await notifyPass(t.deps)).toBe(1);
    expect(t.calls.at(-1)!.params.text).toBe(BOT_TEXT.warnOpen);
    // A check-in starts a new deadline, and its stages are sent again.
    t.setView(view({ lastCheckin: new Date(NOW + 30 * DAY) }));
    t.setNow(NOW + 46 * DAY);
    expect(await notifyPass(t.deps)).toBe(1);
    expect(t.calls.at(-1)!.params.text).toBe(BOT_TEXT.warnHalf("2027-02-05 12:00 UTC"));
  });

  it("lets the liveness watch decide the judged reminder, sent once, and keeps the fixed ones", async () => {
    const t = setup(view());
    t.store.linkTelegramChat({ role: "owner", estate: E }, "7");
    let action: "remind" | "wait" = "wait";
    const looked: number[] = [];
    const deps = { ...t.deps, liveness: async () => (looked.push(1), { action }) };
    t.setNow(NOW + 15 * DAY); // past half: the fixed half reminder is not sent while the watch decides
    expect(await notifyPass(deps)).toBe(0);
    action = "remind";
    expect(await notifyPass(deps)).toBe(1);
    expect(t.calls.at(-1)!.params.text).toBe(BOT_TEXT.warnAgent("2027-01-05 12:00 UTC"));
    expect(await notifyPass(deps)).toBe(0);
    t.setNow(NOW + 26 * DAY);
    expect(await notifyPass(deps)).toBe(1);
    expect(t.calls.at(-1)!.params.text).toBe(BOT_TEXT.warnFifth("2027-01-05 12:00 UTC"));
    expect(looked.length).toBeGreaterThan(0);
  });

  it("works out the stages", () => {
    const v = view();
    expect(ownerStage(v, NOW)).toBeUndefined();
    expect(ownerStage(v, NOW + 14 * DAY)?.stage).toBe("half");
    expect(ownerStage(v, NOW + 23 * DAY)?.stage).toBe("fifth");
    expect(ownerStage(v, NOW + 29 * DAY)?.stage).toBe("missed");
    expect(ownerStage(view({ status: { kind: "Settled" } }), NOW)).toBeUndefined();
  });
});
