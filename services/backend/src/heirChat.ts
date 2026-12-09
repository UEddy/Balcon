/**
 * Agent task (c): the heir chat. Answers general questions about collecting a
 * released valuable, only for the heir that valuable was released to.
 *
 * The heir's question is the only free text the model ever sees, and it is
 * untrusted. Before it leaves the droplet it is redacted: identifiers (account
 * addresses, hashes, document numbers, long numbers, emails) and anything that
 * repeats the owner's note (any three words in a row from it, and its proper
 * names) become [removed]. The model gets the valuable's kind and that redacted
 * question, nothing else; it has no tools, and its answer is plain text checked
 * against a schema. The heir is shown exactly what was sent. Each answer's
 * SHA-256 goes into the agent's hash-chained action log.
 */
import { createHash } from "node:crypto";
import { ChatInput, redactIdentifiers, type ChatOutput } from "./groq.js";
import { authorize, valuableKindOf, type HandoverDeps, type HandoverRefusal } from "./handover.js";

export const QUESTION_MAX = 600;

export type ChatDeps = Pick<HandoverDeps, "access" | "readEstate" | "openNote" | "now" | "log"> & {
  model?: { name: string; chat(input: ChatInput): Promise<ChatOutput> };
  /** Per heir account. False when the heir has asked too much recently. */
  limit(heirAccount: string): boolean;
  /** Appends to the action log; returns the new chain head. */
  logAction(entry: ActionEntry): string;
};

export interface ActionEntry {
  /** The estate and valuable the action is about; none for a sponsor top-up. */
  estate?: { index: bigint; subindex: bigint };
  itemId?: number;
  action: "heir-chat" | "paperwork" | "sponsor-top-up" | "open-claims" | "decline" | "a2a-status" | "liveness-decision" | "take-over" | "open-decision";
  /** SHA-256 hex of the answer or draft as shown, or of the action's record (amount, transaction). */
  outputHash: string;
  /** "rule" for actions the agent takes by fixed rules, with no wording at all. */
  wording: "model" | "template" | "rule";
  model: string | null;
  at: number;
  /**
   * For a decision whose record may be published (the liveness watch's), the
   * exact record whose SHA-256 is outputHash: numbers, a label and a reason,
   * never a name, account or note. Served with the log so anyone can check it.
   */
  detail?: string;
}

export interface ChatAnswer {
  answer: string;
  /** The question exactly as the model received it, after redaction. */
  questionSent: string;
  redacted: boolean;
  wording: "model" | "template";
  model: string | null;
  answerHash: string;
  logHead: string;
}

const WORD = /[\p{L}\p{N}]+(?:'[\p{L}]+)?/gu;

/** Lower-cased words of the note, its three-word runs, and its capitalised words that do not start a sentence. */
function noteFingerprint(note: string) {
  const words = [...note.matchAll(WORD)].map((m) => ({ w: m[0], at: m.index! }));
  const runs = new Set<string>();
  for (let i = 0; i + 2 < words.length; i++) runs.add(`${words[i]!.w} ${words[i + 1]!.w} ${words[i + 2]!.w}`.toLowerCase());
  const names = new Set<string>();
  words.forEach(({ w, at }, i) => {
    const before = note.slice(0, at).trimEnd();
    const startsSentence = i === 0 || /[.!?:\n]$/.test(before);
    if (!startsSentence && w.length >= 3 && /^\p{Lu}/u.test(w)) names.add(w.toLowerCase());
  });
  return { runs, names };
}

/**
 * Everyday words a note may capitalise ("Example Bank") that an heir needs to
 * ask about. Typed in lower case they stay; capitalised, they are removed like
 * any other name from the note.
 */
const EVERYDAY = new Set(
  "account bank box boxes cash coin coins deposit document documents gold house jewellery jewelry key keys land letter money note papers property safe savings share shares silver stock stocks title vault will".split(" "),
);

/** Removes identifiers and anything repeating the note. Pure, so tests can feed it hostile input. */
export function redactQuestion(question: string, note: string): string {
  let q = redactIdentifiers(question.normalize("NFKC").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ").replace(/\{\{|\}\}/g, " "));
  if (note) {
    const { runs, names } = noteFingerprint(note);
    const words = [...q.matchAll(WORD)].map((m) => ({ w: m[0].toLowerCase(), capital: /^\p{Lu}/u.test(m[0]), start: m.index!, end: m.index! + m[0].length }));
    const drop = new Set<number>();
    words.forEach((x, i) => {
      if (names.has(x.w) && (x.capital || !EVERYDAY.has(x.w))) drop.add(i);
      if (i + 2 < words.length && runs.has(`${x.w} ${words[i + 1]!.w} ${words[i + 2]!.w}`)) [i, i + 1, i + 2].forEach((j) => drop.add(j));
    });
    for (const i of [...drop].sort((a, b) => b - a)) q = q.slice(0, words[i]!.start) + "[removed]" + q.slice(words[i]!.end);
  }
  return q.replace(/\[removed\](?:[\s.,;:'"-]*\[removed\])+/g, "[removed]").replace(/\s+/g, " ").trim();
}

export function templateAnswer(kind: "ccd-kept-by-contract" | "held-elsewhere"): string {
  const general =
    kind === "ccd-kept-by-contract"
      ? "The CCD was paid to your Concordium account in the release transaction shown on this page. Open your Concordium wallet to see it, or look the transaction up on the Concordium explorer. For tax or legal questions, ask a local professional."
      : "Use the owner's note in your handover plan to find who holds this valuable. Send them the letter from the paperwork section, and bring your identity document when you collect it. If they ask for more, such as a court document, a lawyer or notary where you live can help.";
  return `${general} The assistant is not available right now, so this is a general answer.`;
}

const sha256hex = (s: string) => createHash("sha256").update(s).digest("hex");

export async function heirChat(
  deps: ChatDeps,
  token: string,
  question: string,
): Promise<{ ok: true; answer: ChatAnswer } | { ok: false; reason: HandoverRefusal | "rate-limited" | "bad-question" }> {
  if (question.length > QUESTION_MAX) return { ok: false, reason: "bad-question" };
  const auth = await authorize(deps, token);
  if (!auth.ok) return auth;
  const { a, item, note } = auth.v;
  if (!deps.limit(a.heir)) return { ok: false, reason: "rate-limited" };

  const questionSent = redactQuestion(question, note);
  if (!questionSent.replace(/\[removed\]/g, "").trim()) return { ok: false, reason: "bad-question" };
  const valuableKind = valuableKindOf(item);

  let answer = templateAnswer(valuableKind);
  let wording: "model" | "template" = "template";
  if (deps.model) {
    try {
      const input = ChatInput.parse({ task: "heir-chat", valuableKind, question: questionSent, language: "en" });
      // Plain text only; a placeholder the model invents is not filled with anything.
      answer = (await deps.model.chat(input)).answer.replace(/\{\{[^}]*\}\}/g, "[...]");
      wording = "model";
    } catch (e) {
      deps.log?.(`heir chat model unavailable, using the fixed answer: ${(e as Error).message}`);
    }
  }

  const answerHash = sha256hex(answer);
  const model = wording === "model" ? (deps.model?.name ?? null) : null;
  const logHead = deps.logAction({ estate: a.estate, itemId: a.itemId, action: "heir-chat", outputHash: answerHash, wording, model, at: deps.now() });
  deps.log?.(`heir chat for <${a.estate.index},${a.estate.subindex}> item ${a.itemId}: answer ${answerHash}, log head ${logHead}`);
  return { ok: true, answer: { answer, questionSent, redacted: questionSent !== question.trim(), wording, model, answerHash, logHead } };
}
