import { useState } from "react";
import { COMMITTED_ATTRIBUTES, normaliseValue, type CommittedAttribute } from "../commitment";
import { formatCcd, parseCcd } from "../estate/ccd";
import { NO_SEALED_NOTE, commitNominee, sealAndStoreNote, setFallback, type EstateRef, type FallbackChoice } from "../estate/flows";
import { MAX_NOTE_CHARS, looksSecret } from "../notes/seal";
import type { Api } from "../estate/api";
import type { NewItem } from "../estate/contract";
import { COPY, errorText } from "../copy";

export interface DraftItem {
  label: string;
  kind: "Ccd" | "OffChain";
  amountMicroCcd: bigint;
  attribute: CommittedAttribute;
  normalised: string;
  commitmentHex: string;
  /** SHA-256 of the sealed note, or NO_SEALED_NOTE. */
  sealedHashHex: string;
  /** What the owner chose if this heir declines, in words; undefined if nothing yet. */
  fallbackSummary?: string;
}

type FallbackKind = "none" | FallbackChoice["kind"];
const ACCOUNT_RE = /^[1-9A-HJ-NP-Za-km-z]{50}$/;
const CHARITY_LABEL_RE = /^[\p{L}\p{N} .,&'()-]{1,60}$/u;
const IF = COPY.ifDeclined;

export const toNewItems = (d: DraftItem[]): NewItem[] =>
  d.map((i) => ({ kind: i.kind, nomineeCommitmentHex: i.commitmentHex, sealedHashHex: i.sealedHashHex, amountMicroCcd: i.amountMicroCcd }));

const ATTRIBUTE_LABEL: Record<CommittedAttribute, string> = { idDocNo: "ID document number", nationalIdNo: "National ID number" };

/**
 * Adds valuables (contract items) to a draft list. For each heir the owner types the document
 * number, sees the normalised value, and confirms it; only then does the
 * backend draw a salt and return the commitment. Nothing goes on-chain here.
 */
export function MapEditor({ api, estate, notesPublicKeyHex, items, onAdd, onRemove }: { api: Api; estate: EstateRef; notesPublicKeyHex: string; items: DraftItem[]; onAdd(i: DraftItem): void; onRemove(index: number): void }) {
  const [label, setLabel] = useState("");
  const [kind, setKind] = useState<"Ccd" | "OffChain">("Ccd");
  const [amount, setAmount] = useState("");
  const [attribute, setAttribute] = useState<CommittedAttribute>("idDocNo");
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const noteProblem = looksSecret(note);
  const noteTooLong = [...note].length > MAX_NOTE_CHARS;
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const normalised = normaliseValue(value);
  // If they decline: a backup heir, a charity, or another heir in this list.
  const [fallbackKind, setFallbackKind] = useState<FallbackKind>("none");
  const [backupValue, setBackupValue] = useState("");
  const [charityAccount, setCharityAccount] = useState("");
  const [charityLabel, setCharityLabel] = useState("");
  const [otherHeir, setOtherHeir] = useState("");
  const backupNormalised = normaliseValue(backupValue);

  const reset = () => {
    setLabel("");
    setAmount("");
    setValue("");
    setNote("");
    setFallbackKind("none");
    setBackupValue("");
    setCharityAccount("");
    setCharityLabel("");
    setOtherHeir("");
    setChecking(false);
  };

  const review = () => {
    setError("");
    try {
      if (kind === "Ccd") parseCcd(amount);
      if (!label.trim()) throw new Error(COPY.nameMissing);
      if (!normalised) throw new Error(COPY.numberMissing);
      if (noteProblem) throw new Error(COPY.noteSecret[noteProblem]);
      if (noteTooLong) throw new Error(COPY.noteTooLong(MAX_NOTE_CHARS));
      if (fallbackKind === "backup" && !backupNormalised) throw new Error(COPY.numberMissing);
      if (fallbackKind === "charity" && !ACCOUNT_RE.test(charityAccount.trim())) throw new Error(IF.accountInvalid);
      if (fallbackKind === "charity" && !CHARITY_LABEL_RE.test(charityLabel.trim())) throw new Error(IF.labelMissing);
      if (fallbackKind === "other-heir" && !items.some((i) => i.commitmentHex === otherHeir)) throw new Error(IF.noOtherHeirs);
      setChecking(true);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const confirm = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await commitNominee(api, estate, attribute, value);
      if (r.normalised !== normalised) throw new Error(COPY.serverReadDifferently);
      const sealedHashHex = note.trim() ? await sealAndStoreNote(api, notesPublicKeyHex, estate, r.commitmentHex, note.trim()) : NO_SEALED_NOTE;
      let fallbackSummary: string | undefined;
      if (fallbackKind === "backup") {
        const b = await commitNominee(api, estate, attribute, backupValue);
        if (b.normalised !== backupNormalised) throw new Error(COPY.serverReadDifferently);
        await setFallback(api, estate, r.commitmentHex, { kind: "backup", commitmentHex: b.commitmentHex });
        fallbackSummary = IF.summary.backup(b.normalised.slice(-2));
      } else if (fallbackKind === "charity") {
        await setFallback(api, estate, r.commitmentHex, { kind: "charity", account: charityAccount.trim(), label: charityLabel.trim() });
        fallbackSummary = IF.summary.charity(charityLabel.trim());
      } else if (fallbackKind === "other-heir") {
        await setFallback(api, estate, r.commitmentHex, { kind: "other-heir", commitmentHex: otherHeir });
        fallbackSummary = IF.summary["other-heir"](items.find((i) => i.commitmentHex === otherHeir)?.label ?? "");
      }
      onAdd({ label: label.trim(), kind, amountMicroCcd: kind === "Ccd" ? parseCcd(amount) : 0n, attribute, normalised, commitmentHex: r.commitmentHex, sealedHashHex, ...(fallbackSummary ? { fallbackSummary } : {}) });
      reset();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      {items.length === 0 ? (
        <p>{COPY.firstValuableHint}</p>
      ) : (
        <>
          <h3>{COPY.draftTitle}</h3>
          <ol>
            {items.map((i, n) => (
              <li key={i.commitmentHex}>
                {i.label}: {i.kind === "Ccd" ? formatCcd(i.amountMicroCcd) : COPY.heldElsewhere}; heir by {ATTRIBUTE_LABEL[i.attribute]} ending {i.normalised.slice(-2)}; {i.sealedHashHex === NO_SEALED_NOTE ? COPY.noNote : COPY.noteSealed}
                {i.fallbackSummary ? `; ${i.fallbackSummary}` : ""}{" "}
                <button onClick={() => onRemove(n)}>{COPY.remove}</button>
              </li>
            ))}
          </ol>
        </>
      )}

      <h3>{COPY.addValuable}</h3>
      <label>
        {COPY.name} <input value={label} onChange={(e) => setLabel(e.target.value)} disabled={checking} data-shortcut="new" aria-keyshortcuts="N" />
      </label>
      <label>
        {COPY.kind}{" "}
        <select value={kind} onChange={(e) => setKind(e.target.value as "Ccd" | "OffChain")} disabled={checking}>
          <option value="Ccd">{COPY.kindCcd}</option>
          <option value="OffChain">{COPY.kindElsewhere}</option>
        </select>
      </label>
      {kind === "Ccd" && (
        <label>
          {COPY.amountCcd} <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} disabled={checking} />
        </label>
      )}
      <label>
        {COPY.heirIdentifiedBy}{" "}
        <select value={attribute} onChange={(e) => setAttribute(e.target.value as CommittedAttribute)} disabled={checking}>
          {COMMITTED_ATTRIBUTES.map((a) => (
            <option key={a} value={a}>
              {ATTRIBUTE_LABEL[a]}
            </option>
          ))}
        </select>
      </label>
      <label>
        {COPY.heirsNumber(ATTRIBUTE_LABEL[attribute])} <input autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} disabled={checking} />
      </label>

      <fieldset className="if-declined">
        <legend>{IF.label}</legend>
        <small>{IF.help}</small>
        <select aria-label={IF.label} value={fallbackKind} onChange={(e) => setFallbackKind(e.target.value as FallbackKind)} disabled={checking}>
          <option value="none">{IF.none}</option>
          <option value="backup">{IF.backup}</option>
          <option value="charity">{IF.charity}</option>
          <option value="other-heir">{IF.otherHeir}</option>
        </select>
        {fallbackKind === "backup" && (
          <label>
            {IF.backupNumber(ATTRIBUTE_LABEL[attribute])} <input autoComplete="off" value={backupValue} onChange={(e) => setBackupValue(e.target.value)} disabled={checking} />
          </label>
        )}
        {fallbackKind === "charity" && (
          <>
            <label>
              {IF.charityLabel} <input value={charityLabel} maxLength={60} onChange={(e) => setCharityLabel(e.target.value)} disabled={checking} />
            </label>
            <label>
              {IF.charityAccount} <input autoComplete="off" spellCheck={false} value={charityAccount} onChange={(e) => setCharityAccount(e.target.value)} disabled={checking} />
            </label>
            <small>{IF.charityTestnet}</small>
          </>
        )}
        {fallbackKind === "other-heir" &&
          (items.length === 0 ? (
            <p>{IF.noOtherHeirs}</p>
          ) : (
            <label>
              {IF.otherHeirPick}{" "}
              <select value={otherHeir} onChange={(e) => setOtherHeir(e.target.value)} disabled={checking}>
                <option value="">{IF.none}</option>
                {items.map((i) => (
                  <option key={i.commitmentHex} value={i.commitmentHex}>
                    {IF.otherHeirOption(i.label, i.normalised.slice(-2))}
                  </option>
                ))}
              </select>
            </label>
          ))}
      </fieldset>

      <label>
        {COPY.noteLabel}
        <textarea value={note} onChange={(e) => setNote(e.target.value)} disabled={checking} rows={4} maxLength={MAX_NOTE_CHARS * 2} aria-describedby="note-help" />
      </label>
      <small id="note-help">{COPY.noteHelp}</small>
      {noteProblem && <p role="alert">{COPY.noteSecret[noteProblem]}</p>}
      {noteTooLong && <p role="alert">{COPY.noteTooLong(MAX_NOTE_CHARS)}</p>}

      {!checking ? (
        <button onClick={review} disabled={!!noteProblem || noteTooLong}>{COPY.review}</button>
      ) : (
        <div role="group" aria-label="Confirm the heir's number">
          <p>
            {COPY.matchExactly} <strong><code>{normalised}</code></strong>
          </p>
          {fallbackKind === "backup" && (
            <p>
              {IF.backupNumber(ATTRIBUTE_LABEL[attribute])}: <strong><code>{backupNormalised}</code></strong>
            </p>
          )}
          <p>{COPY.normalisedNote}</p>
          {note.trim() && <p>{COPY.noteWillSeal}</p>}
          <button disabled={busy || !!noteProblem || noteTooLong} onClick={() => void confirm()}>
            {COPY.confirmAdd}
          </button>
          <button disabled={busy} onClick={() => setChecking(false)}>
            {COPY.edit}
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
