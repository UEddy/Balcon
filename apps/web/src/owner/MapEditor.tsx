import { useState } from "react";
import { COMMITTED_ATTRIBUTES, normaliseValue, type CommittedAttribute } from "../commitment";
import { formatCcd, parseCcd } from "../estate/ccd";
import { NO_SEALED_NOTE, commitNominee, type EstateRef } from "../estate/flows";
import type { Api } from "../estate/api";
import type { NewItem } from "../estate/contract";

export interface DraftItem {
  label: string;
  kind: "Ccd" | "OffChain";
  amountMicroCcd: bigint;
  attribute: CommittedAttribute;
  normalised: string;
  commitmentHex: string;
}

export const toNewItems = (d: DraftItem[]): NewItem[] =>
  d.map((i) => ({ kind: i.kind, nomineeCommitmentHex: i.commitmentHex, sealedHashHex: NO_SEALED_NOTE, amountMicroCcd: i.amountMicroCcd }));

const ATTRIBUTE_LABEL: Record<CommittedAttribute, string> = { idDocNo: "ID document number", nationalIdNo: "National ID number" };

/**
 * Adds items to a draft map. For each heir the owner types the document
 * number, sees the normalised value, and confirms it; only then does the
 * backend draw a salt and return the commitment. Nothing goes on-chain here.
 */
export function MapEditor({ api, estate, items, onAdd, onRemove }: { api: Api; estate: EstateRef; items: DraftItem[]; onAdd(i: DraftItem): void; onRemove(index: number): void }) {
  const [label, setLabel] = useState("");
  const [kind, setKind] = useState<"Ccd" | "OffChain">("Ccd");
  const [amount, setAmount] = useState("");
  const [attribute, setAttribute] = useState<CommittedAttribute>("idDocNo");
  const [value, setValue] = useState("");
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const normalised = normaliseValue(value);

  const reset = () => {
    setLabel("");
    setAmount("");
    setValue("");
    setChecking(false);
  };

  const review = () => {
    setError("");
    try {
      if (kind === "Ccd") parseCcd(amount);
      if (!label.trim()) throw new Error("Give the item a name.");
      if (!normalised) throw new Error("Enter the heir's document number.");
      setChecking(true);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const confirm = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await commitNominee(api, estate, attribute, value);
      if (r.normalised !== normalised) throw new Error("The server read the number differently. Nothing was saved; please re-enter it.");
      onAdd({ label: label.trim(), kind, amountMicroCcd: kind === "Ccd" ? parseCcd(amount) : 0n, attribute, normalised, commitmentHex: r.commitmentHex });
      reset();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <h2>Family map (draft)</h2>
      {items.length === 0 ? (
        <p>No items yet.</p>
      ) : (
        <ol>
          {items.map((i, n) => (
            <li key={i.commitmentHex}>
              {i.label}: {i.kind === "Ccd" ? formatCcd(i.amountMicroCcd) : "held elsewhere"}; heir by {ATTRIBUTE_LABEL[i.attribute]} ending {i.normalised.slice(-2)}{" "}
              <button onClick={() => onRemove(n)}>Remove</button>
            </li>
          ))}
        </ol>
      )}

      <h3>Add an item</h3>
      <label>
        Name <input value={label} onChange={(e) => setLabel(e.target.value)} disabled={checking} />
      </label>
      <label>
        Kind{" "}
        <select value={kind} onChange={(e) => setKind(e.target.value as "Ccd" | "OffChain")} disabled={checking}>
          <option value="Ccd">CCD held by the estate</option>
          <option value="OffChain">Held elsewhere</option>
        </select>
      </label>
      {kind === "Ccd" && (
        <label>
          Amount (CCD) <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} disabled={checking} />
        </label>
      )}
      <label>
        Heir identified by{" "}
        <select value={attribute} onChange={(e) => setAttribute(e.target.value as CommittedAttribute)} disabled={checking}>
          {COMMITTED_ATTRIBUTES.map((a) => (
            <option key={a} value={a}>
              {ATTRIBUTE_LABEL[a]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Heir's {ATTRIBUTE_LABEL[attribute]} <input autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} disabled={checking} />
      </label>

      {!checking ? (
        <button onClick={review}>Review</button>
      ) : (
        <div role="group" aria-label="Confirm the heir's number">
          <p>
            Balcon will match the heir by exactly this value: <strong><code>{normalised}</code></strong>
          </p>
          <p>Spaces and dashes are removed and letters are uppercased. Check it against the heir's document.</p>
          <button disabled={busy} onClick={() => void confirm()}>
            Confirm and add
          </button>
          <button disabled={busy} onClick={() => setChecking(false)}>
            Edit
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
