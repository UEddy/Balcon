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
import { SpendCapReached } from "./spendCap.js";
import { AuthRefused, WalletSignature, clearedSessionCookie, readSessionCookie, sessionCookie, type AuthService } from "./auth.js";
import { NomineeBody, createNominee, type NomineeDeps } from "./nominees.js";
import { NoteBody, uploadNote, type NoteDeps } from "./notes.js";
import type { EstateJson, TxJson } from "./reads.js";
import { PAYMENT_HEADERS, encodeHeader, type SetupOutcome } from "./x402.js";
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
  sponsor: {
    plan(req: SponsorRequest): Promise<SponsorPlan>;
    sign(plan: Extract<SponsorPlan, { ok: true }>, sender: AccountAddress.Type): Promise<unknown>;
  };
  heartbeat: {
    check(req: HeartbeatRequest, sessionAccount: string | undefined): Promise<{ ok: true } | { ok: false; reason: HeartbeatRefusal }>;
    submit(req: HeartbeatRequest): Promise<string>;
  };
  reads: {
    config(): { network: "testnet"; executor: string; moduleRef: string; setupFeeMicroCcd: string; notesPublicKeyHex: string };
    estate(estate: { index: bigint; subindex: bigint }): Promise<EstateJson | undefined>;
    tx(hashHex: string): Promise<TxJson>;
  };
  auth: AuthService;
  nominees: NomineeDeps;
  notes: NoteDeps;
  setupFee(estate: { index: bigint; subindex: bigint }, paymentHeader: string | undefined): Promise<SetupOutcome>;
  /** Present only when BALCON_IDTEST_ENABLED=true. */
  idtest?: IdTestService;
  log?: (line: string) => void;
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

  app.get("/api/tx/:hash", async (req, res) => {
    const { hash } = parse(z.object({ hash: z.string().regex(/^[0-9a-fA-F]{64}$/) }).strict(), req.params);
    res.set("Cache-Control", "no-store").json(await deps.reads.tx(hash));
  });

  app.post("/api/claims/start", async (req, res) => {
    const body = parse(StartClaimBody, req.body);
    const r = await deps.claims.startClaim(body.estate, body.itemId, body.connectionId);
    res.json(wire({ claimId: r.claimId, request: r.request, anchorTx: r.anchorTx }));
  });

  app.post("/api/claims/complete", async (req, res) => {
    const body = parse(CompleteClaimBody, req.body);
    res.json(await deps.claims.completeClaim(body.claimId, body.presentation));
  });

  app.post("/api/sponsor", async (req, res) => {
    const body = parse(SponsorRequest, req.body);
    const plan = await deps.sponsor.plan(body);
    if (!plan.ok) throw new HttpError(refusalStatus(plan.reason), plan.reason);
    res.json({ transaction: await deps.sponsor.sign(plan, AccountAddress.fromBase58(body.sender)) });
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

  // x402: 402 with PAYMENT-REQUIRED until a finalized payment is shown.
  app.post("/api/estates/:index/:subindex/setup", async (req, res) => {
    const estate = parse(z.object({ index: u64, subindex: u64 }).strict(), req.params);
    const header = PAYMENT_HEADERS.map((h) => req.get(h)).find((v) => v !== undefined);
    const r = await deps.setupFee(estate, header);
    if (r.status === 402) {
      res.set("PAYMENT-REQUIRED", encodeHeader(r.body)).set("Cache-Control", "no-store");
    }
    if (r.status === 200 && r.paymentResponse) res.set("PAYMENT-RESPONSE", encodeHeader(r.paymentResponse));
    res.status(r.status).json(r.body);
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
    if (err instanceof ClaimRefused) return void res.status(422).json({ error: err.reason });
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
