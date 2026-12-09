/**
 * Agent task (a): the heir's handover plan.
 *
 * After a claim is attested, the heir's browser gets an access token for that
 * one valuable. Once the valuable is released, the token opens a plan: steps
 * and a letter draft. The wording comes from the model (or a fixed template if
 * the model is unavailable) with placeholders only; the droplet then fills in
 * the decrypted note and the on-chain details locally. Note contents never go
 * to the model provider. Each plan's first opening is logged on-chain with
 * register_data: the hash of a record naming the contract, the valuable, the
 * model and the template, never the note.
 */
import { createHash, randomBytes } from "node:crypto";
import { AccountAddress } from "@concordium/web-sdk";
import type { EstateRef } from "./claims.js";
import type { EstateView } from "./contract.js";
import { PLACEHOLDERS, type ChatInput, type ChatOutput, type ModelInput, type ModelOutput, type PaperworkInput, type PaperworkOutput } from "./groq.js";
import { NO_SEALED_NOTE, type OpenRefusal } from "./notes.js";

/** The model behind the agent tasks: wording with placeholders, never personal data. */
export interface AgentModel {
  name: string;
  plan(input: ModelInput): Promise<ModelOutput>;
  paperwork(input: PaperworkInput): Promise<PaperworkOutput>;
  chat(input: ChatInput): Promise<ChatOutput>;
}

export const ACCESS_TTL_MS = 180 * 24 * 3_600_000;

const sha256hex = (s: string | Uint8Array) => createHash("sha256").update(s).digest("hex");

export interface HeirAccess {
  estate: EstateRef;
  itemId: number;
  heir: string;
  expiresAt: number;
}

export interface AccessStore {
  putAccess(tokenHash: string, a: HeirAccess): void;
  access(tokenHash: string): HeirAccess | undefined;
}

/** Issues the heir's access token for one attested valuable. Only its SHA-256 is stored. */
export function issueAccess(store: AccessStore, a: Omit<HeirAccess, "expiresAt">, now: number): string {
  const token = randomBytes(32).toString("hex");
  store.putAccess(sha256hex(token), { ...a, expiresAt: now + ACCESS_TTL_MS });
  return token;
}

/** The fixed plan used when no model is configured or the model fails. Same placeholders as the model's. */
export function templatePlan(input: ModelInput): ModelOutput {
  const note = input.hasNote ? ["Read the owner's note to you: {{NOTE}}"] : [];
  if (input.valuableKind === "ccd-kept-by-contract") {
    return {
      steps: [
        ...note,
        "{{AMOUNT_CCD}} has been paid to your Concordium account {{PAYOUT_ACCOUNT}} in transaction {{RELEASE_TX}}.",
        "Open your Concordium wallet and check the balance of that account.",
        "Keep this page and the transaction number with your records.",
      ],
      letter_title: "Notice of a completed handover",
      letter_body:
        "To [name of the person or office]:\n\nI am [your full name], the named heir of {{VALUABLE}} left through Balcon. Balcon confirmed my identity with Concordium ID and released it to my account in transaction {{RELEASE_TX}}.\n\n[your full name]",
    };
  }
  return {
    steps: [
      ...note,
      "Identify who holds {{VALUABLE}} today, using the note where it says so.",
      "Gather your identity document and this handover record, including transaction {{RELEASE_TX}}.",
      "Contact the holder, send the letter below, and ask what else they need from you.",
    ],
    letter_title: "Request to collect an inherited valuable",
    letter_body:
      "To [name of the person or institution holding it]:\n\nI am [your full name], the named heir of {{VALUABLE}}. Balcon confirmed my identity with Concordium ID and recorded the handover on the Concordium blockchain in transaction {{RELEASE_TX}}.\n\nPlease tell me what you need from me to collect it.\n\n[your full name]\n[your contact details]",
  };
}

/** Fills the known placeholders; any other {{...}} the model invented becomes a blank for the heir. */
export function fill(text: string, values: Record<(typeof PLACEHOLDERS)[number], string>): string {
  // The amount already carries its unit, so a model that writes "{{AMOUNT_CCD}} CCD" does not print "CCD CCD".
  // The note is quoted so it reads as the owner's words wherever the model put it, and a note that ends a sentence itself does not get a second full stop.
  const note = values["{{NOTE}}"].trim();
  const quoted = note === "" || note.startsWith("[") ? note : `\u201c${note}\u201d`;
  const endsSentence = /[.!?]$/.test(note);
  return text
    .replace(/\{\{NOTE\}\}(\.)?/g, (_m, stop: string | undefined) => `{{NOTE}}${stop && !endsSentence ? stop : ""}`)
    .replace(/\{\{AMOUNT_CCD\}\}(\s*CCD\b)?/g, "{{AMOUNT_CCD}}")
    .replace(/\{\{[A-Z_]{1,32}\}\}/g, (p) => (p === "{{NOTE}}" ? quoted : p in values ? values[p as keyof typeof values] : "[...]"));
}

export interface HandoverDeps {
  access(tokenHash: string): HeirAccess | undefined;
  readEstate(estate: EstateRef): Promise<EstateView>;
  /** Opens the released note for the heir: the only path to plaintext. */
  openNote(estate: EstateRef, itemId: number, heir: AccountAddress.Type): Promise<{ ok: true; text: string } | { ok: false; reason: OpenRefusal }>;
  /** The release transaction of an item, if known. */
  releaseTx(estate: EstateRef, itemId: number): Promise<string | undefined>;
  model?: AgentModel;
  /** Registers a 32-byte hash on-chain; returns the transaction hash. */
  anchor(hash: Uint8Array): Promise<string>;
  logged(estate: EstateRef, itemId: number): string | undefined;
  setLogged(estate: EstateRef, itemId: number, tx: string): void;
  log?: (line: string) => void;
  now(): number;
}

export type HandoverRefusal = "bad-token" | "token-expired" | "item-not-found" | "not-released" | "not-your-item" | OpenRefusal;

export interface HandoverPlan {
  valuable: string;
  steps: string[];
  letter: { title: string; body: string };
  wording: "model" | "template";
  model: string | null;
  actionLogTx: string | null;
  /** The kind of valuable, for the heir page's suggested questions. */
  kind: "ccd-kept-by-contract" | "held-elsewhere";
  /** The paperwork drafts that fit this valuable. */
  documents: ("custodian-letter" | "key-holder-note" | "completion-notice")[];
}

/** Model templates per input. They hold no personal data, so caching them is safe. */
const templates = new Map<string, { out: ModelOutput; wording: "model" | "template" }>();

async function wordingFor(deps: HandoverDeps, input: ModelInput) {
  const key = JSON.stringify(input);
  const hit = templates.get(key);
  if (hit) return hit;
  let r: { out: ModelOutput; wording: "model" | "template" } = { out: templatePlan(input), wording: "template" };
  if (deps.model) {
    try {
      r = { out: await deps.model.plan(input), wording: "model" };
    } catch (e) {
      deps.log?.(`handover model unavailable, using the fixed template: ${(e as Error).message}`);
    }
  }
  if (r.wording === "model") templates.set(key, r);
  return r;
}

export function clearTemplateCache(): void {
  templates.clear();
}

/** A released valuable the token opens, with its note if any. Shared by the plan, the paperwork and the chat. */
export interface Authorized {
  a: HeirAccess;
  heir: AccountAddress.Type;
  view: EstateView;
  item: EstateView["items"][number];
  position: number;
  hasNote: boolean;
  note: string;
}

/** Checks the token, that its valuable is released to this heir, and opens the note. Only for released valuables. */
export async function authorize(
  deps: Pick<HandoverDeps, "access" | "readEstate" | "openNote" | "now">,
  token: string,
  opts: { openNote: boolean } = { openNote: true },
): Promise<{ ok: true; v: Authorized } | { ok: false; reason: HandoverRefusal }> {
  if (!/^[0-9a-f]{64}$/.test(token)) return { ok: false, reason: "bad-token" };
  const a = deps.access(sha256hex(token));
  if (!a) return { ok: false, reason: "bad-token" };
  if (deps.now() > a.expiresAt) return { ok: false, reason: "token-expired" };
  const heir = AccountAddress.fromBase58(a.heir);

  const view = await deps.readEstate(a.estate);
  const position = view.items.findIndex((i) => i.id === a.itemId);
  const item = view.items[position];
  if (!item) return { ok: false, reason: "item-not-found" };
  if (!item.attestation || !AccountAddress.equals(item.attestation.heir, heir)) return { ok: false, reason: "not-your-item" };
  if (!item.released) return { ok: false, reason: "not-released" };

  const hasNote = !Buffer.from(item.sealedHash).equals(Buffer.from(NO_SEALED_NOTE));
  let note = "";
  if (hasNote && opts.openNote) {
    const opened = await deps.openNote(a.estate, a.itemId, heir);
    if (!opened.ok) return { ok: false, reason: opened.reason };
    note = opened.text;
  }
  return { ok: true, v: { a, heir, view, item, position, hasNote, note } };
}

export const valuableKindOf = (item: EstateView["items"][number]) => (item.kind === "Ccd" ? "ccd-kept-by-contract" : "held-elsewhere") as "ccd-kept-by-contract" | "held-elsewhere";

/** The values the droplet fills in locally, never sent to the model. */
export async function localValues(deps: Pick<HandoverDeps, "releaseTx">, v: Authorized) {
  return {
    "{{NOTE}}": v.note,
    "{{VALUABLE}}": `Valuable ${v.position + 1} of ${v.view.items.length}`,
    "{{AMOUNT_CCD}}": `${(Number(v.item.amountMicroCcd) / 1e6).toLocaleString("en-US", { maximumFractionDigits: 6 })} CCD`,
    "{{PAYOUT_ACCOUNT}}": v.a.heir,
    "{{RELEASE_TX}}": (await deps.releaseTx(v.a.estate, v.a.itemId)) ?? "[the release transaction, shown on the claim page]",
  };
}

export async function handoverPlan(deps: HandoverDeps, token: string): Promise<{ ok: true; plan: HandoverPlan } | { ok: false; reason: HandoverRefusal }> {
  const auth = await authorize(deps, token);
  if (!auth.ok) return auth;
  const { a, item, hasNote } = auth.v;

  // Built from enums and a boolean only: nothing from the note, the heir or the chain's addresses.
  const input: ModelInput = { task: "handover-plan", valuableKind: valuableKindOf(item), hasNote, language: "en" };
  const { out, wording } = await wordingFor(deps, input);

  const values = await localValues(deps, auth.v);
  const valuable = values["{{VALUABLE}}"];
  const letterValues = { ...values, "{{NOTE}}": "[what the owner's note says about it, if you choose to share it]" };

  let actionLogTx = deps.logged(a.estate, a.itemId) ?? null;
  if (!actionLogTx) {
    const record = JSON.stringify({
      action: "handover-plan",
      contract: `${a.estate.index},${a.estate.subindex}`,
      item: a.itemId,
      wording,
      model: wording === "model" ? (deps.model?.name ?? null) : null,
      template: sha256hex(JSON.stringify(out)),
      at: new Date(deps.now()).toISOString(),
    });
    try {
      actionLogTx = await deps.anchor(new Uint8Array(createHash("sha256").update(record).digest()));
      deps.setLogged(a.estate, a.itemId, actionLogTx);
      deps.log?.(`handover plan for <${a.estate.index},${a.estate.subindex}> item ${a.itemId} logged in ${actionLogTx}: ${record}`);
    } catch (e) {
      deps.log?.(`handover action log not anchored yet: ${(e as Error).message}`);
    }
  }

  return {
    ok: true,
    plan: {
      valuable,
      steps: out.steps.map((s) => fill(s, values)),
      // The letter goes to someone else, so the owner's private note never goes into it, whatever the wording.
      letter: { title: fill(out.letter_title, letterValues), body: fill(out.letter_body, letterValues) },
      wording,
      model: wording === "model" ? (deps.model?.name ?? null) : null,
      actionLogTx,
      kind: valuableKindOf(item),
      documents: item.kind === "Ccd" ? ["completion-notice"] : ["custodian-letter", "key-holder-note", "completion-notice"],
    },
  };
}
