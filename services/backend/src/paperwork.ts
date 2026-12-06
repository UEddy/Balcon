/**
 * Agent task (b): paperwork drafts for a released valuable, ready for the heir
 * to send: a letter to the bank or custodian, a note to whoever holds a key,
 * and a notice that the handover is complete.
 *
 * Same rule as the handover plan: the model sees only the valuable's kind and
 * which document to write, and writes with placeholders; the droplet fills in
 * the amount, payout account and release transaction locally. Drafts go to
 * third parties, so the owner's private note is never put into one, not even
 * locally.
 */
import { createHash } from "node:crypto";
import { PAPERWORK_DOCUMENTS, type PaperworkInput, type PaperworkOutput } from "./groq.js";
import type { ActionEntry } from "./heirChat.js";
import { authorize, fill, localValues, valuableKindOf, type HandoverDeps, type HandoverRefusal } from "./handover.js";

export type PaperworkDocument = (typeof PAPERWORK_DOCUMENTS)[number];

export type PaperworkDeps = Pick<HandoverDeps, "access" | "readEstate" | "openNote" | "releaseTx" | "now" | "log"> & {
  model?: { name: string; paperwork(input: PaperworkInput): Promise<PaperworkOutput> };
  logAction(entry: ActionEntry): string;
};

export interface PaperworkDraft {
  document: PaperworkDocument;
  title: string;
  body: string;
  wording: "model" | "template";
  model: string | null;
  /** SHA-256 of the wording before local filling: identical for every heir, so it names the template, not the person. */
  templateHash: string;
  /** The agent's action log head after recording this draft. */
  logHead: string;
}

/** Which drafts fit a kind of valuable. CCD is already paid out, so only the notice applies. */
export function documentsFor(kind: "ccd-kept-by-contract" | "held-elsewhere"): PaperworkDocument[] {
  return kind === "ccd-kept-by-contract" ? ["completion-notice"] : [...PAPERWORK_DOCUMENTS];
}

const SIGN = "\n\n[your full name]\n[your contact details]";

export function templatePaperwork(input: PaperworkInput): PaperworkOutput {
  switch (input.document) {
    case "custodian-letter":
      return {
        title: "Request to collect an inherited valuable",
        body:
          "To [name of the bank, custodian or institution]:\n\nI am the named heir of {{VALUABLE}}, which I understand you hold: [what it is, as the owner's note describes it]. The owner's executor on Balcon confirmed my identity with Concordium ID and recorded the handover on the Concordium blockchain in transaction {{RELEASE_TX}}.\n\nPlease tell me which documents you need from me to hand it over, and how to arrange it." +
          SIGN,
      };
    case "key-holder-note":
      return {
        title: "About the key you hold",
        body:
          "Dear [name of the person holding the key, code or papers],\n\nI am the named heir of {{VALUABLE}}. The owner's executor on Balcon confirmed my identity and recorded the handover on the Concordium blockchain in transaction {{RELEASE_TX}}. I understand you hold [the key, code or papers] for it.\n\nCould we arrange a time to meet so I can collect it? I am happy to show my identity document." +
          SIGN,
      };
    case "completion-notice":
      return input.valuableKind === "ccd-kept-by-contract"
        ? {
            title: "Notice of a completed handover",
            body:
              "To [name of the person or office]:\n\nThis is to record that {{VALUABLE}}, {{AMOUNT_CCD}}, has been handed over to me as the named heir. It was paid to my Concordium account {{PAYOUT_ACCOUNT}} in transaction {{RELEASE_TX}}, after the owner's executor on Balcon confirmed my identity with Concordium ID." +
              SIGN,
          }
        : {
            title: "Notice of a completed handover",
            body:
              "To [name of the person or office]:\n\nThis is to record that I, the named heir, have received {{VALUABLE}}: [what it is]. The owner's executor on Balcon confirmed my identity with Concordium ID and recorded the handover on the Concordium blockchain in transaction {{RELEASE_TX}}. I collected it on [date] from [who held it]." +
              SIGN,
          };
  }
}

/** Model wording per input. It holds no personal data, so caching it is safe. */
const cache = new Map<string, PaperworkOutput>();
export function clearPaperworkCache(): void {
  cache.clear();
}

export async function paperworkDraft(
  deps: PaperworkDeps,
  token: string,
  document: PaperworkDocument,
): Promise<{ ok: true; draft: PaperworkDraft } | { ok: false; reason: HandoverRefusal | "document-not-for-this-valuable" }> {
  const auth = await authorize(deps, token, { openNote: false });
  if (!auth.ok) return auth;
  const valuableKind = valuableKindOf(auth.v.item);
  if (!documentsFor(valuableKind).includes(document)) return { ok: false, reason: "document-not-for-this-valuable" };

  const input: PaperworkInput = { task: "paperwork", valuableKind, document, language: "en" };
  const key = JSON.stringify(input);
  let out = cache.get(key);
  let wording: "model" | "template" = out ? "model" : "template";
  if (!out && deps.model) {
    try {
      out = await deps.model.paperwork(input);
      cache.set(key, out);
      wording = "model";
    } catch (e) {
      deps.log?.(`paperwork model unavailable, using the fixed template: ${(e as Error).message}`);
    }
  }
  out ??= templatePaperwork(input);

  // The note is never filled into a draft for a third party.
  const values = { ...(await localValues(deps, auth.v)), "{{NOTE}}": "[what the owner's note says about it]" };
  const title = fill(out.title, values);
  const body = fill(out.body, values);
  const model = wording === "model" ? (deps.model?.name ?? null) : null;
  const sha = (x: string) => createHash("sha256").update(x).digest("hex");
  const logHead = deps.logAction({ estate: auth.v.a.estate, itemId: auth.v.a.itemId, action: "paperwork", outputHash: sha(`${title}\n\n${body}`), wording, model, at: deps.now() });
  return { ok: true, draft: { document, title, body, wording, model, templateHash: sha(JSON.stringify(out)), logHead } };
}
