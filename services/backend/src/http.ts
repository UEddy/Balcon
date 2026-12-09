/**
 * HTTP API. The web app on Vercel rewrites /api/* to Caddy on the droplet,
 * which proxies to this process on 127.0.0.1, so the browser stays on one
 * origin and there is no CORS. Every body is parsed strictly. No forwarding
 * header is trusted: rate limits key on Concordium accounts and estates.
 */
import express, { type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { AccountAddress } from "@concordium/web-sdk";
import { ClaimRefused, CompleteClaimBody, type ClaimService } from "./claims.js";
import { CompleteLookupBody, LookupRefused, StartLookupBody, type LookupService } from "./lookup.js";
import { SpendCapReached } from "./spendCap.js";
import { AuthRefused, WalletSignature, clearedSessionCookie, readSessionCookie, sessionCookie, type AuthService } from "./auth.js";
import { NomineeBody, createNominee, type NomineeDeps } from "./nominees.js";
import { NoteBody, uploadNote, type NoteDeps } from "./notes.js";
import { FallbackBody, type FallbackRefusal } from "./fallback.js";
import type { LinkRefusal } from "./telegram.js";
import { BADGE_HEADER, type A2aOutcome } from "./a2a.js";
import type { EstateJson, TxJson } from "./reads.js";
import { PAYMENT_HEADERS, encodeHeader, type YearOutcome, type yearStatus } from "./x402.js";
import type { HandoverPlan, HandoverRefusal } from "./handover.js";
import type { PaperworkDraft } from "./paperwork.js";
import type { ChatAnswer } from "./heirChat.js";
import { PAPERWORK_DOCUMENTS } from "./groq.js";
import { IdTestRequestBody, IdTestVerifyBody, type IdTestService } from "./idtest.js";
import {
  HeartbeatRequest,
  SponsorRequest,
  type HeartbeatRefusal,
  type SponsorPlan,
  type SponsorRefusal,
} from "./sponsor.js";

const u64 = z.string().regex(/^\d{1,20}$/).transform(BigInt).refine((v) => v < 2n ** 64n);
const StartClaimBody = z
  .object({
    estate: z.object({ index: u64, subindex: u64 }).strict(),
    itemId: z.number().int().min(0).max(0xffffffff),
    connectionId: z.string().min(1).max(256),
  })
  .strict();

export interface AppDeps {
  claims: ClaimService;
  /** "No number? Check with your ID." Optional so tests can leave it out. */
  lookup?: Pick<LookupService, "start" | "complete">;
  sponsor: {
    plan(req: SponsorRequest): Promise<SponsorPlan>;
    sign(plan: Extract<SponsorPlan, { ok: true }>, sender: AccountAddress.Type): Promise<{ transaction: unknown; spendId: string }>;
    /** The owner's wallet sent the sponsored transaction: its hash, so the real fee replaces the reservation. */
    submitted?(spendId: string, txHash: string): boolean;
  };
  heartbeat: {
    check(req: HeartbeatRequest, sessionAccount: string | undefined): Promise<{ ok: true } | { ok: false; reason: HeartbeatRefusal }>;
    submit(req: HeartbeatRequest): Promise<string>;
  };
  reads: {
    config(): { network: "testnet"; executor: string; moduleRef: string; setupFeeMicroCcd: string; yearlyFeeMicroCcd: string; notesPublicKeyHex: string; telegramBot?: string | null; release?: string | null };
    estate(estate: { index: bigint; subindex: bigint }): Promise<EstateJson | undefined>;
    tx(hashHex: string): Promise<TxJson>;
  };
  auth: AuthService;
  nominees: NomineeDeps;
  notes: NoteDeps;
  year: {
    status(account: AccountAddress.Type): ReturnType<typeof yearStatus>;
    pay(account: AccountAddress.Type, paymentHeader: string | undefined): Promise<YearOutcome>;
  };
  /** Opens claims for an estate whose owner missed the deadline; checks it is a Balcon estate and rate-limits. */
  openClaims(estate: { index: bigint; subindex: bigint }): Promise<{ opened: boolean; tx?: string } | { refused: "not-a-balcon-estate" | "rate-limited" }>;
  /** The testnet Agent Registry module's embedded schema, base64, for the owner's registry page. */
  registrySchema(): Promise<string | undefined>;
  handover(token: string): Promise<{ ok: true; plan: HandoverPlan } | { ok: false; reason: HandoverRefusal }>;
  paperwork(token: string, document: (typeof PAPERWORK_DOCUMENTS)[number]): Promise<{ ok: true; draft: PaperworkDraft } | { ok: false; reason: HandoverRefusal | "document-not-for-this-valuable" }>;
  heirChat(token: string, question: string): Promise<{ ok: true; answer: ChatAnswer } | { ok: false; reason: HandoverRefusal | "rate-limited" | "bad-question" }>;
  /** If they decline: the owner's choices per heir. Optional so tests can leave it out. */
  fallbacks?: {
    set(sessionAccount: string | undefined, estate: { index: bigint; subindex: bigint }, body: z.infer<typeof FallbackBody>): Promise<{ ok: true; recordHash: string; record: string } | { ok: false; reason: FallbackRefusal }>;
    list(estate: { index: bigint; subindex: bigint }): { heir: string; record: string; recordHash: string; anchorTx: string | null }[];
  };
  /** One-time Telegram bot links, made by the owner. Optional so tests can leave it out. */
  telegram?: {
    link(sessionAccount: string | undefined, estate: { index: bigint; subindex: bigint }, role: "heir" | "owner", commitmentHex?: string): Promise<{ ok: true; url: string; expiresAt: number } | { ok: false; reason: LinkRefusal }>;
  };
  /** Paid status answers for other agents with a Verified by Concordium badge. Optional so tests can leave it out. */
  a2a?: (estate: { index: bigint; subindex: bigint }, badge: string | undefined, payment: string | undefined) => Promise<A2aOutcome>;
  /** The agent's public action log and its on-chain anchors. Optional so tests can leave it out. */
  /** Signs a salt-escrow key proof (escrow.ts) for this backend; rate-limited. Optional so tests can leave it out. */
  escrowKeyProof?(nonceHex: string): Promise<{ ok: true; proof: unknown } | { ok: false; reason: "rate-limited" }>;
  agentLog?: {
    entries(fromSeq: number, limit: number): { seq: number; record: string; recordHash: string; chainHash: string; detail: string | null }[];
    anchors(): { day: string; seq: number; chainHash: string; txHash: string }[];
  };
  /** Present only when BALCON_IDTEST_ENABLED=true. */
  idtest?: IdTestService;
  log?: (line: string) => void;
}

export const AGENT_LOG_PAGE = 500;

function heirStatus(reason: string): number {
  return reason === "bad-token" || reason === "token-expired" ? 401 : reason === "item-not-found" ? 404 : 403;
}

class HttpError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
  }
}

const parse = <T>(schema: z.ZodType<T>, body: unknown): T => {
  const r = schema.safeParse(body);
  if (!r.success) throw new HttpError(400, "bad-request");
  return r.data;
};

/** JSON with bigints that fit sent as numbers, larger ones as strings. */
const wire = (v: unknown) =>
  JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? (x <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(x) : x.toString()) : x)));

const refusalStatus = (reason: SponsorRefusal | HeartbeatRefusal) => (reason === "rate-limited" ? 429 : reason === "not-logged-in" ? 401 : 403);

export function createApp(deps: AppDeps) {
  const app = express();
  const log = deps.log ?? ((line: string) => console.log(line));
  app.disable("x-powered-by");
  app.use(express.json({ limit: "256kb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.get("/api/config", (_req, res) => {
    res.json(deps.reads.config());
  });

  app.get("/api/estates/:index/:subindex", async (req, res) => {
    const estate = parse(z.object({ index: u64, subindex: u64 }).strict(), req.params);
    const view = await deps.reads.estate(estate);
    if (!view) throw new HttpError(404, "not-a-balcon-estate");
    res.set("Cache-Control", "no-store").json(view);
  });

  app.get("/api/registry/schema", async (_req, res) => {
    const schema = await deps.registrySchema();
    if (!schema) throw new HttpError(404, "no-schema");
    res.set("Cache-Control", "public, max-age=3600").json({ moduleSchemaBase64: schema });
  });

  app.get("/api/tx/:hash", async (req, res) => {
    const { hash } = parse(z.object({ hash: z.string().regex(/^[0-9a-fA-F]{64}$/) }).strict(), req.params);
    res.set("Cache-Control", "no-store").json(await deps.reads.tx(hash));
  });

  app.post("/api/claims/start", async (req, res) => {
    const body = parse(StartClaimBody, req.body);
    const r = await deps.claims.startClaim(body.estate, body.itemId, body.connectionId);
    res.json(wire({ claimId: r.claimId, request: r.request, anchorTx: r.anchorTx }));
  });

  // Anyone may ask once the owner has missed the deadline; the executor sends openChallenge.
  app.post("/api/estates/:index/:subindex/open-claims", async (req, res) => {
    const estate = parse(z.object({ index: u64, subindex: u64 }).strict(), req.params);
    const r = await deps.openClaims(estate);
    if ("refused" in r) throw new HttpError(r.refused === "rate-limited" ? 429 : 404, r.refused);
    res.set("Cache-Control", "no-store").json(r);
  });

  app.post("/api/claims/complete", async (req, res) => {
    const body = parse(CompleteClaimBody, req.body);
    res.json(await deps.claims.completeClaim(body.claimId, body.presentation));
  });

  // A ready check: the heir proves their ID matches before anything happens; nothing is attested or paid.
  app.post("/api/ready/start", async (req, res) => {
    const body = parse(StartClaimBody, req.body);
    const r = await deps.claims.startClaim(body.estate, body.itemId, body.connectionId, "ready");
    res.set("Cache-Control", "no-store").json(wire({ claimId: r.claimId, request: r.request, anchorTx: r.anchorTx }));
  });

  app.post("/api/ready/complete", async (req, res) => {
    const body = parse(CompleteClaimBody, req.body);
    res.set("Cache-Control", "no-store").json(await deps.claims.completeReady(body.claimId, body.presentation));
  });

  // Opening a claimed valuable from another browser: the heir proves their ID again and gets a new handover key.
  app.post("/api/reopen/start", async (req, res) => {
    const body = parse(StartClaimBody, req.body);
    const r = await deps.claims.startClaim(body.estate, body.itemId, body.connectionId, "reopen");
    res.set("Cache-Control", "no-store").json(wire({ claimId: r.claimId, request: r.request, anchorTx: r.anchorTx }));
  });

  app.post("/api/reopen/complete", async (req, res) => {
    const body = parse(CompleteClaimBody, req.body);
    res.set("Cache-Control", "no-store").json(await deps.claims.completeReopen(body.claimId, body.presentation));
  });

  // Declining: the same ID proof as a claim, under its own request, so a claim's proof cannot decline.
  app.post("/api/declines/start", async (req, res) => {
    const body = parse(StartClaimBody, req.body);
    const r = await deps.claims.startClaim(body.estate, body.itemId, body.connectionId, "decline");
    res.set("Cache-Control", "no-store").json(wire({ claimId: r.claimId, request: r.request, anchorTx: r.anchorTx }));
  });

  app.post("/api/declines/complete", async (req, res) => {
    const body = parse(CompleteClaimBody, req.body);
    res.set("Cache-Control", "no-store").json(await deps.claims.completeDecline(body.claimId, body.presentation));
  });

  // The owner's "If they decline" choice for one heir; its SHA-256 is anchored on-chain.
  app.post("/api/estates/:index/:subindex/fallbacks", async (req, res) => {
    if (!deps.fallbacks) throw new HttpError(404, "not-found");
    const estate = parse(z.object({ index: u64, subindex: u64 }).strict(), req.params);
    const body = parse(FallbackBody, req.body);
    const r = await deps.fallbacks.set(deps.auth.sessionAccount(readSessionCookie(req.get("cookie"))), estate, body);
    if (!r.ok) throw new HttpError(r.reason === "not-logged-in" ? 401 : r.reason === "rate-limited" ? 429 : r.reason === "not-a-balcon-estate" ? 404 : r.reason === "not-owner" || r.reason === "year-lapsed" ? 403 : 422, r.reason);
    res.set("Cache-Control", "no-store").json({ recordHash: r.recordHash, record: r.record });
  });

  // "Let them know" and the owner's own warnings: a one-time link that opens Balcon's Telegram bot.
  const telegramLink = async (req: Request, res: Response, role: "heir" | "owner", commitmentHex?: string) => {
    if (!deps.telegram) throw new HttpError(404, "telegram-off");
    const estate = parse(z.object({ index: u64, subindex: u64 }).strict(), req.params);
    const r = await deps.telegram.link(deps.auth.sessionAccount(readSessionCookie(req.get("cookie"))), estate, role, commitmentHex);
    if (!r.ok) throw new HttpError(r.reason === "not-logged-in" ? 401 : r.reason === "rate-limited" ? 429 : r.reason === "not-a-balcon-estate" || r.reason === "telegram-off" ? 404 : r.reason === "not-owner" ? 403 : 422, r.reason);
    res.set("Cache-Control", "no-store").json({ url: r.url, expiresAt: r.expiresAt });
  };
  app.post("/api/estates/:index/:subindex/telegram/heir-link", async (req, res) => {
    const { commitmentHex } = parse(z.object({ commitmentHex: z.string().regex(/^[0-9a-f]{64}$/) }).strict(), req.body);
    await telegramLink(req, res, "heir", commitmentHex);
  });
  app.post("/api/estates/:index/:subindex/telegram/owner-link", async (req, res) => {
    await telegramLink(req, res, "owner");
  });

  // Agent to agent: the public status of an estate's claims, for a small x402 fee, to agents with a testnet badge.
  app.get("/api/a2a/estates/:index/:subindex/status", async (req, res) => {
    if (!deps.a2a) throw new HttpError(404, "not-found");
    const estate = parse(z.object({ index: u64, subindex: u64 }).strict(), req.params);
    const r = await deps.a2a(estate, req.get(BADGE_HEADER), PAYMENT_HEADERS.map((h) => req.get(h)).find((v) => v !== undefined));
    res.set("Cache-Control", "no-store");
    if (r.status === 402) return void res.set("PAYMENT-REQUIRED", encodeHeader(r.body)).status(402).json(r.body);
    if (r.status === 200) res.set("PAYMENT-RESPONSE", encodeHeader(r.paymentResponse));
    res.status(r.status).json(r.body);
  });

  // Anyone may read the choices, recompute each hash and find it on-chain. Commitments only: no names, no numbers.
  app.get("/api/estates/:index/:subindex/fallbacks", (req, res) => {
    if (!deps.fallbacks) throw new HttpError(404, "not-found");
    const estate = parse(z.object({ index: u64, subindex: u64 }).strict(), req.params);
    res.set("Cache-Control", "no-store").json({ fallbacks: deps.fallbacks.list(estate) });
  });

  // The agent's action log, for anyone to rebuild the hash chain and compare its head with the daily on-chain anchor
  // (scripts/verify-agent-log.mjs). Each row is the exact record that was hashed: labels and hashes, no person or account.
  app.get("/api/agent/log", (req, res) => {
    if (!deps.agentLog) throw new HttpError(404, "not-found");
    const q = parse(z.object({ from: z.coerce.number().int().min(1).max(Number.MAX_SAFE_INTEGER).default(1), limit: z.coerce.number().int().min(1).max(AGENT_LOG_PAGE).default(AGENT_LOG_PAGE) }).strict(), req.query);
    const entries = deps.agentLog.entries(q.from, q.limit);
    res.set("Cache-Control", "no-store").json({ genesis: "00".repeat(32), entries, next: entries.length === q.limit ? entries.at(-1)!.seq + 1 : null });
  });
  app.get("/api/escrow/key-proof", async (req, res) => {
    if (!deps.escrowKeyProof) throw new HttpError(404, "not-found");
    const q = parse(z.object({ nonce: z.string().regex(/^[0-9a-f]{64}$/) }).strict(), req.query);
    const r = await deps.escrowKeyProof(q.nonce);
    if (!r.ok) throw new HttpError(429, r.reason);
    res.set("Cache-Control", "no-store").json(r.proof);
  });
  app.get("/api/agent/log/anchors", (_req, res) => {
    if (!deps.agentLog) throw new HttpError(404, "not-found");
    res.set("Cache-Control", "no-store").json({ anchors: deps.agentLog.anchors() });
  });

  app.post("/api/lookup/start", async (req, res) => {
    if (!deps.lookup) throw new HttpError(404, "not-found");
    const body = parse(StartLookupBody, req.body);
    const r = await deps.lookup.start(body.connectionId, body.attribute);
    res.set("Cache-Control", "no-store").json(wire({ lookupId: r.lookupId, request: r.request, anchorTx: r.anchorTx }));
  });

  app.post("/api/lookup/complete", async (req, res) => {
    if (!deps.lookup) throw new HttpError(404, "not-found");
    const body = parse(CompleteLookupBody, req.body);
    res.set("Cache-Control", "no-store").json(await deps.lookup.complete(body.lookupId, body.presentation));
  });

  // The heir's handover plan. The access token travels in the body, never in a URL.
  app.post("/api/handover", async (req, res) => {
    const { token } = parse(z.object({ token: z.string().regex(/^[0-9a-f]{64}$/) }).strict(), req.body);
    const r = await deps.handover(token);
    res.set("Cache-Control", "no-store");
    if (!r.ok) throw new HttpError(heirStatus(r.reason), r.reason);
    res.json(r.plan);
  });

  // Agent task (b): one paperwork draft for a released valuable.
  app.post("/api/paperwork", async (req, res) => {
    const { token, document } = parse(z.object({ token: z.string().regex(/^[0-9a-f]{64}$/), document: z.enum(PAPERWORK_DOCUMENTS) }).strict(), req.body);
    const r = await deps.paperwork(token, document);
    res.set("Cache-Control", "no-store");
    if (!r.ok) throw new HttpError(heirStatus(r.reason), r.reason);
    res.json(r.draft);
  });

  // Agent task (c): the heir chat, only for the heir a valuable was released to.
  app.post("/api/heir-chat", async (req, res) => {
    const { token, question } = parse(z.object({ token: z.string().regex(/^[0-9a-f]{64}$/), question: z.string().min(1).max(600) }).strict(), req.body);
    const r = await deps.heirChat(token, question);
    res.set("Cache-Control", "no-store");
    if (!r.ok) throw new HttpError(r.reason === "rate-limited" ? 429 : r.reason === "bad-question" ? 400 : heirStatus(r.reason), r.reason);
    res.json(r.answer);
  });

  app.post("/api/sponsor", async (req, res) => {
    const body = parse(SponsorRequest, req.body);
    const plan = await deps.sponsor.plan(body);
    if (!plan.ok) throw new HttpError(refusalStatus(plan.reason), plan.reason);
    const signed = await deps.sponsor.sign(plan, AccountAddress.fromBase58(body.sender));
    res.json({ transaction: signed.transaction, spendId: signed.spendId });
  });

  app.post("/api/sponsor/submitted", (req, res) => {
    const body = parse(z.object({ spendId: z.uuid(), txHash: z.string().regex(/^[0-9a-fA-F]{64}$/) }).strict(), req.body);
    res.set("Cache-Control", "no-store").json({ recorded: deps.sponsor.submitted?.(body.spendId, body.txHash) ?? false });
  });

  app.post("/api/heartbeat", async (req, res) => {
    const body = parse(HeartbeatRequest, req.body);
    const account = deps.auth.sessionAccount(readSessionCookie(req.get("cookie")));
    const check = await deps.heartbeat.check(body, account);
    if (!check.ok) throw new HttpError(refusalStatus(check.reason), check.reason);
    res.json({ tx: await deps.heartbeat.submit(body) });
  });

  // Passkey login. Bodies from the browser's WebAuthn JSON are checked by @simplewebauthn.
  const WebAuthnJson = z.object({ id: z.string().max(1024), rawId: z.string().max(1024), type: z.literal("public-key"), response: z.record(z.string(), z.unknown()) }).passthrough();

  app.post("/api/auth/register/options", async (req, res) => {
    const { account } = parse(z.object({ account: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{50}$/) }).strict(), req.body);
    res.json(await deps.auth.registrationOptions(account));
  });

  app.post("/api/auth/register", async (req, res) => {
    const body = parse(z.object({ response: WebAuthnJson, walletSignature: WalletSignature }).strict(), req.body);
    const r = await deps.auth.register(body.response as never, body.walletSignature);
    res.set("Set-Cookie", sessionCookie(r.token)).json({ account: r.account });
  });

  app.post("/api/auth/login/options", async (_req, res) => {
    res.json(await deps.auth.loginOptions());
  });

  app.post("/api/auth/login", async (req, res) => {
    const body = parse(z.object({ response: WebAuthnJson }).strict(), req.body);
    const r = await deps.auth.login(body.response as never);
    res.set("Set-Cookie", sessionCookie(r.token)).json({ account: r.account });
  });

  app.post("/api/auth/logout", (req, res) => {
    deps.auth.logout(readSessionCookie(req.get("cookie")));
    res.set("Set-Cookie", clearedSessionCookie).json({ ok: true });
  });

  app.get("/api/auth/me", (req, res) => {
    const account = deps.auth.sessionAccount(readSessionCookie(req.get("cookie")));
    if (!account) throw new HttpError(401, "not-logged-in");
    res.json({ account });
  });

  app.post("/api/estates/:index/:subindex/nominees", async (req, res) => {
    const estate = parse(z.object({ index: u64, subindex: u64 }).strict(), req.params);
    const body = parse(NomineeBody, req.body);
    const account = deps.auth.sessionAccount(readSessionCookie(req.get("cookie")));
    const r = await createNominee(deps.nominees, account, estate, body);
    if (!r.ok) throw new HttpError(r.reason === "not-logged-in" ? 401 : r.reason === "rate-limited" ? 429 : r.reason === "not-a-balcon-estate" ? 404 : 403, r.reason);
    res.set("Cache-Control", "no-store").json({ commitmentHex: r.commitmentHex, normalised: r.normalised });
  });

  // Sealed notes: the browser has already encrypted the note; only sealed bytes arrive here.
  app.post("/api/estates/:index/:subindex/notes", express.json({ limit: "16kb" }), async (req, res) => {
    const estate = parse(z.object({ index: u64, subindex: u64 }).strict(), req.params);
    const body = parse(NoteBody, req.body);
    const account = deps.auth.sessionAccount(readSessionCookie(req.get("cookie")));
    const r = await uploadNote(deps.notes, account, estate, body);
    if (!r.ok) throw new HttpError(r.reason === "not-logged-in" ? 401 : r.reason === "rate-limited" ? 429 : r.reason === "not-a-balcon-estate" ? 404 : r.reason === "bad-note" ? 400 : 403, r.reason);
    res.set("Cache-Control", "no-store").json({ sealedHashHex: r.sealedHashHex });
  });

  // The yearly fee, per owner account. Anyone may read whether an account's year runs.
  const accountParam = z.object({ account: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{50}$/) }).strict();
  const parseAccount = (params: unknown) => {
    try {
      return AccountAddress.fromBase58(parse(accountParam, params).account);
    } catch {
      throw new HttpError(400, "bad-request");
    }
  };

  app.get("/api/owners/:account/year", (req, res) => {
    res.set("Cache-Control", "no-store").json(deps.year.status(parseAccount(req.params)));
  });

  // x402: 402 with PAYMENT-REQUIRED until a finalized payment from this account is shown.
  // With a passkey in the body, a fee transfer whose memo names the passkey's
  // challenge also links the passkey and opens a session.
  app.post("/api/owners/:account/year", async (req, res) => {
    const account = parseAccount(req.params);
    const body = parse(z.object({ passkey: WebAuthnJson.optional() }).strict(), req.body ?? {});
    const header = PAYMENT_HEADERS.map((h) => req.get(h)).find((v) => v !== undefined);
    const r = await deps.year.pay(account, header);
    res.set("Cache-Control", "no-store");
    if (r.status === 402) return void res.set("PAYMENT-REQUIRED", encodeHeader(r.body)).status(402).json(r.body);
    res.set("PAYMENT-RESPONSE", encodeHeader(r.paymentResponse));
    if (!body.passkey) return void res.json(r.body);
    try {
      const login = await deps.auth.registerWithPayment(body.passkey as never, { payer: AccountAddress.toBase58(account), memoHex: r.memoHex });
      res.set("Set-Cookie", sessionCookie(login.token)).json({ ...r.body, passkey: "linked", account: login.account });
    } catch (e) {
      // The year is paid either way; the client falls back to a wallet message signature.
      if (!(e instanceof AuthRefused)) throw e;
      res.json({ ...r.body, passkey: e.reason });
    }
  });

  app.post("/api/idtest/request", async (req, res) => {
    if (!deps.idtest) throw new HttpError(404, "not-found");
    const body = parse(IdTestRequestBody, req.body);
    const r = await deps.idtest.request(body.connectionId, body.attribute);
    if (!r.ok) throw new HttpError(429, r.error);
    res.json(wire({ testId: r.testId, request: r.request, anchorTx: r.anchorTx }));
  });

  app.post("/api/idtest/verify", async (req, res) => {
    if (!deps.idtest) throw new HttpError(404, "not-found");
    const body = parse(IdTestVerifyBody, req.body);
    res.json(await deps.idtest.verify(body.testId, body.presentation));
  });

  app.use("/api", (_req, _res, next) => next(new HttpError(404, "not-found")));

  // Express 5 passes rejected promises from handlers here.
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) return void res.status(err.status).json({ error: err.code });
    if (err instanceof AuthRefused) return void res.status(err.reason === "rate-limited" ? 429 : 401).json({ error: err.reason });
    if (err instanceof SpendCapReached) return void res.status(429).json({ error: "daily-cap" });
    // The message is the reason and, for a refused proof, the verifier's detail with any value redacted (proofRefusal.ts).
    if (err instanceof ClaimRefused || err instanceof LookupRefused) log(`refused ${req.method} ${req.path}: ${err.message}`);
    if (err instanceof ClaimRefused) return void res.status(err.reason === "rate-limited" ? 429 : 422).json({ error: err.reason });
    if (err instanceof LookupRefused) return void res.status(err.reason === "rate-limited" || err.reason === "daily-limit" ? 429 : 422).json({ error: err.reason });
    if (err && typeof err === "object" && "type" in err && (err as { type: string }).type === "entity.parse.failed") {
      return void res.status(400).json({ error: "bad-request" });
    }
    if (err && typeof err === "object" && "type" in err && (err as { type: string }).type === "entity.too.large") {
      return void res.status(413).json({ error: "too-large" });
    }
    log(`${req.method} ${req.path} failed: ${err instanceof Error ? err.message : String(err)}`);
    res.status(500).json({ error: "internal" });
  });

  return app;
}
