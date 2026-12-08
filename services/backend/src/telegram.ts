/**
 * Telegram: Balcon's bot tells heirs when something was left to them and warns
 * owners before each check-in deadline.
 *
 * A bot cannot message anyone first, so the connection is made at "Let them
 * know": the owner's link opens the bot with a one-time token, and pressing
 * Start links that chat to one heir slot (an heir's commitment) or to the
 * owner's warnings. Only the chat id is kept, never a name or a username, and
 * only the SHA-256 of each token. /stop removes every link of a chat.
 *
 * Messages carry no details: not what, how much or from whom. Each is sent at
 * most once (recorded before sending, released again if sending fails). The
 * bot token lives only in the droplet's environment and is never logged.
 *
 * Bot API: https://core.telegram.org/bots/api (getUpdates, sendMessage,
 * deleteWebhook, inline keyboard url buttons) and deep links
 * https://core.telegram.org/api/links#bot-links (start parameter up to 64
 * characters of A-Z, a-z, 0-9, _ and -).
 */
import { createHash, randomBytes } from "node:crypto";
import { AccountAddress } from "@concordium/web-sdk";
import type { EstateRef } from "./claims.js";
import type { EstateView } from "./contract.js";
import type { TelegramSlot } from "./store.js";

export interface TelegramClient {
  call<T>(method: string, params: Record<string, unknown>, timeoutMs?: number): Promise<T>;
}

/** A plain fetch client for the Bot API. Errors name the method and Telegram's description, never the URL, which holds the token. */
export function telegramClient(token: string, fetchImpl: typeof fetch = fetch): TelegramClient {
  return {
    async call<T>(method: string, params: Record<string, unknown>, timeoutMs = 15_000): Promise<T> {
      let res: Response;
      try {
        res = await fetchImpl(`https://api.telegram.org/bot${token}/${method}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(params),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        throw new Error(`telegram ${method}: network error`);
      }
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: T; description?: string };
      if (!body.ok) throw new Error(`telegram ${method}: ${String(body.description ?? res.status).slice(0, 200)}`);
      return body.result as T;
    },
  };
}

// Link tokens

/** How long a "Let them know" link works. */
export const LINK_TTL_MS = 30 * 24 * 3_600_000;
export const newLinkToken = () => randomBytes(32).toString("base64url");
export const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

export type LinkRefusal = "telegram-off" | "not-logged-in" | "not-a-balcon-estate" | "not-owner" | "unknown-heir" | "rate-limited";

export interface LinkDeps {
  /** The bot's username; undefined when Telegram is off. */
  botUsername: string | undefined;
  estateOwner(estate: EstateRef): Promise<AccountAddress.Type | undefined>;
  /** True if this backend holds a salt for the commitment (an heir or backup heir the owner added). */
  knowsCommitment(estate: EstateRef, commitment: Uint8Array): boolean;
  putToken(tokenHash: string, t: TelegramSlot & { expiresAt: number }): void;
  limit(key: string): boolean;
  now(): number;
}

/** The owner makes a one-time bot link for one heir (by commitment) or for their own warnings. */
export async function telegramLink(
  d: LinkDeps,
  sessionAccount: string | undefined,
  estate: EstateRef,
  role: "heir" | "owner",
  commitmentHex?: string,
): Promise<{ ok: true; url: string; expiresAt: number } | { ok: false; reason: LinkRefusal }> {
  if (!d.botUsername) return { ok: false, reason: "telegram-off" };
  if (!sessionAccount) return { ok: false, reason: "not-logged-in" };
  const owner = await d.estateOwner(estate);
  if (!owner) return { ok: false, reason: "not-a-balcon-estate" };
  if (!AccountAddress.equals(owner, AccountAddress.fromBase58(sessionAccount))) return { ok: false, reason: "not-owner" };
  const commitment = role === "heir" && commitmentHex ? new Uint8Array(Buffer.from(commitmentHex, "hex")) : undefined;
  if (role === "heir" && (!commitment || !d.knowsCommitment(estate, commitment))) return { ok: false, reason: "unknown-heir" };
  if (!d.limit(`telegram:${sessionAccount}`)) return { ok: false, reason: "rate-limited" };
  const token = newLinkToken();
  const expiresAt = d.now() + LINK_TTL_MS;
  d.putToken(tokenHash(token), { role, estate, ...(commitment ? { commitment } : {}), expiresAt });
  return { ok: true, url: `https://t.me/${d.botUsername}?start=${token}`, expiresAt };
}

// What the bot says. No names, amounts or senders, ever.

export const BOT_TEXT = {
  heirLinked: "You're connected. If anything is ever left to you, Balcon will message you here. Send /stop to stop.",
  ownerLinked: "You're connected. Balcon will remind you here before each check-in deadline. Send /stop to stop.",
  badLink: "This link has expired or was already used. Ask for a new one.",
  noLink: "This is Balcon's bot. To connect, open the link you were sent from Balcon.",
  stopped: "Disconnected. Balcon won't message you here again.",
  notLinked: "This chat isn't connected to Balcon.",
  leftToYou: "Something was left to you. Open Balcon to receive it or to decline it.",
  leftToYouFallback: "Something was left to you. Open Balcon to receive it.",
  accept: "Accept",
  decline: "Decline",
  openBalcon: "Open Balcon",
  warnHalf: (deadline: string) => `Half of your check-in time has passed. Check in on Balcon by ${deadline}.`,
  warnAgent: (deadline: string) => `A good moment to check in: please check in on Balcon by ${deadline}.`,
  warnFifth: (deadline: string) => `Your check-in deadline is close: ${deadline}. Check in on Balcon so nothing opens to your heirs.`,
  warnMissed: "You missed your check-in deadline. Check in on Balcon now, before claims open.",
  warnOpen: "Claims are open because a check-in was missed. If you're fine, check in on Balcon now to close them.",
} as const;

// Updates from the bot

interface Update {
  update_id: number;
  message?: { chat?: { id?: number; type?: string }; text?: string };
}

export interface BotDeps {
  client: TelegramClient;
  takeToken(tokenHash: string, now: number): TelegramSlot | undefined;
  link(slot: TelegramSlot, chatId: string): void;
  unlink(chatId: string): number;
  log(line: string): void;
  now(): number;
}

/** Handles one update: /start with a token links the chat, /stop unlinks it. Private chats only. */
export async function handleUpdate(d: BotDeps, u: Update): Promise<void> {
  const chat = u.message?.chat;
  const text = u.message?.text?.trim();
  if (!chat || chat.type !== "private" || typeof chat.id !== "number" || !text) return;
  const chatId = String(chat.id);
  const reply = (t: string) => d.client.call("sendMessage", { chat_id: chat.id, text: t });
  const start = /^\/start(?:@\w+)?(?:\s+([A-Za-z0-9_-]{1,64}))?$/.exec(text);
  if (start) {
    if (!start[1]) return void (await reply(BOT_TEXT.noLink));
    const slot = d.takeToken(tokenHash(start[1]), d.now());
    if (!slot) return void (await reply(BOT_TEXT.badLink));
    d.link(slot, chatId);
    d.log(`telegram: a chat was linked as ${slot.role}`);
    return void (await reply(slot.role === "owner" ? BOT_TEXT.ownerLinked : BOT_TEXT.heirLinked));
  }
  if (/^\/stop(?:@\w+)?$/.test(text)) {
    const n = d.unlink(chatId);
    if (n > 0) d.log("telegram: a chat was unlinked");
    return void (await reply(n > 0 ? BOT_TEXT.stopped : BOT_TEXT.notLinked));
  }
}

/** One long poll. Returns the next offset. */
export async function pollOnce(d: BotDeps, offset: number, timeoutSec = 25): Promise<number> {
  const updates = await d.client.call<Update[]>("getUpdates", { offset, timeout: timeoutSec, allowed_updates: ["message"] }, (timeoutSec + 10) * 1000);
  let next = offset;
  for (const u of updates) {
    next = Math.max(next, u.update_id + 1);
    try {
      await handleUpdate(d, u);
    } catch (e) {
      d.log(`telegram update not handled: ${(e as Error).message}`);
    }
  }
  return next;
}

// Notifications

export interface NotifyDeps {
  client: TelegramClient;
  /** The web app's origin, for the buttons. */
  origin: string;
  /** Estates with a linked chat. */
  estates(): EstateRef[];
  isBalconEstate(estate: EstateRef): Promise<boolean>;
  readEstate(estate: EstateRef): Promise<EstateView>;
  /** Whose proof a valuable needs now: its heir's, or the fallback heir's after a decline; undefined for a charity. */
  claimant(estate: EstateRef, item: { id: number; nomineeCommitment: Uint8Array }): Uint8Array | undefined;
  chats(slot: TelegramSlot): string[];
  /** Records a message as sent; false if it already was. */
  mark(key: string, at: number): boolean;
  unmark(key: string): void;
  log(line: string): void;
  now(): number;
  /**
   * The liveness watch (livenessAgent.ts). When present it decides the judged
   * reminder in place of the fixed half-time one; the reminders at a fifth
   * left, after the deadline and when claims open stay fixed.
   */
  liveness?: (estate: EstateRef, view: EstateView) => Promise<{ action: "remind" | "wait" } | undefined>;
}

export type OwnerStage = "half" | "fifth" | "missed" | "open";

/** The owner's warning stage now, or undefined when none is due. One message per stage per deadline. */
export function ownerStage(view: EstateView, now: number): { stage: OwnerStage; deadline: number; key: string } | undefined {
  if (view.status.kind === "Challenge") return { stage: "open", deadline: 0, key: `open:${view.status.since.getTime()}` };
  if (view.status.kind !== "Active") return undefined;
  const interval = Number(view.checkinIntervalMs);
  const deadline = view.lastCheckin.getTime() + interval;
  const left = deadline - now;
  const stage: OwnerStage | undefined = left <= 0 ? "missed" : left <= interval / 5 ? "fifth" : left <= interval / 2 ? "half" : undefined;
  return stage && { stage, deadline, key: `${view.lastCheckin.getTime()}:${stage}` };
}

const utc = (ms: number) => `${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`;
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const name = (e: EstateRef) => `${e.index},${e.subindex}`;

/** One pass: tells linked heirs about valuables open to them, and warns linked owners. Never throws; returns how many messages it sent. */
export async function notifyPass(d: NotifyDeps): Promise<number> {
  let sent = 0;
  const send = async (key: string, chatId: string, text: string, buttons: { text: string; url: string }[]) => {
    if (!d.mark(key, d.now())) return;
    try {
      await d.client.call("sendMessage", { chat_id: chatId, text, reply_markup: { inline_keyboard: [buttons] } });
      sent += 1;
      // Telegram asks bots to stay near one message a second per chat.
      await new Promise((r) => setTimeout(r, 50));
    } catch (e) {
      d.unmark(key);
      d.log(`telegram message not sent: ${(e as Error).message}`);
    }
  };
  for (const estate of d.estates()) {
    try {
      if (!(await d.isBalconEstate(estate))) continue;
      const view = await d.readEstate(estate);

      if (view.status.kind === "Challenge") {
        const since = view.status.since.getTime();
        for (const item of view.items) {
          if (item.released || item.attestation) continue;
          const claimant = d.claimant(estate, item);
          if (!claimant) continue;
          const own = hex(claimant) === hex(item.nomineeCommitment);
          const link = new URL("/heir", d.origin);
          link.searchParams.set("v", estate.index.toString());
          link.searchParams.set("i", String(item.id));
          const accept = link.toString();
          link.searchParams.set("d", "1");
          const buttons = own ? [{ text: BOT_TEXT.accept, url: accept }, { text: BOT_TEXT.decline, url: link.toString() }] : [{ text: BOT_TEXT.accept, url: accept }];
          for (const chat of d.chats({ role: "heir", estate, commitment: claimant })) {
            await send(`left:${name(estate)}:${item.id}:${hex(claimant)}:${since}:${chat}`, chat, own ? BOT_TEXT.leftToYou : BOT_TEXT.leftToYouFallback, buttons);
          }
        }
      }

      const owners = d.chats({ role: "owner", estate });
      const due = owners.length > 0 ? ownerStage(view, d.now()) : undefined;
      if (owners.length > 0 && d.liveness && view.status.kind === "Active") {
        const decision = await d.liveness(estate, view);
        if (decision?.action === "remind") {
          const deadline = view.lastCheckin.getTime() + Number(view.checkinIntervalMs);
          for (const chat of owners) await send(`warn:${name(estate)}:${view.lastCheckin.getTime()}:agent:${chat}`, chat, BOT_TEXT.warnAgent(utc(deadline)), [{ text: BOT_TEXT.openBalcon, url: new URL("/app", d.origin).toString() }]);
        }
      }
      if (due && !(due.stage === "half" && d.liveness)) {
        const text =
          due.stage === "half" ? BOT_TEXT.warnHalf(utc(due.deadline)) : due.stage === "fifth" ? BOT_TEXT.warnFifth(utc(due.deadline)) : due.stage === "missed" ? BOT_TEXT.warnMissed : BOT_TEXT.warnOpen;
        for (const chat of owners) await send(`warn:${name(estate)}:${due.key}:${chat}`, chat, text, [{ text: BOT_TEXT.openBalcon, url: new URL("/app", d.origin).toString() }]);
      }
    } catch (e) {
      d.log(`telegram pass for <${name(estate)}> failed: ${(e as Error).message}`);
    }
  }
  return sent;
}

export const NOTIFY_EVERY_MS = 30_000;
