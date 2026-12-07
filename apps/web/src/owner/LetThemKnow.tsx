import { useState } from "react";
import { COPY } from "../copy";
import type { EstateRef } from "../estate/flows";
import { claimLinkPath } from "../heir/claimLink";

const T = COPY.letThemKnow;

/** Told or not, per valuable: kept in this browser only, never sent to Balcon's server. */
export const toldKey = (estate: EstateRef, itemId: number) => `balcon-told:${estate.index}:${estate.subindex}:${itemId}`;

/** The message the owner sends: it says the heir was named, never what or how much. */
export function letThemKnowMessage(origin: string, estate: EstateRef, itemId: number): { text: string; url: string } {
  return { text: T.message, url: new URL(claimLinkPath(estate, itemId), origin).toString() };
}

/**
 * "Let them know", optional and per saved valuable. Opens the phone's share
 * sheet where there is one; otherwise copies the message and link.
 */
export function LetThemKnow({ estate, items, storage = localStorage }: { estate: EstateRef; items: { id: number }[]; storage?: Storage }) {
  const [, redraw] = useState(0);
  const [copied, setCopied] = useState<number>();
  if (items.length === 0) return null;

  const mark = (id: number, told: boolean) => {
    if (told) storage.setItem(toldKey(estate, id), "1");
    else storage.removeItem(toldKey(estate, id));
    redraw((n) => n + 1);
  };

  const send = async (id: number) => {
    const { text, url } = letThemKnowMessage(location.origin, estate, id);
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ text, url });
        mark(id, true);
      } catch {
        // Closing the share sheet is not an error, and leaves the heir marked as not told.
      }
      return;
    }
    await navigator.clipboard.writeText(`${text} ${url}`);
    setCopied(id);
    mark(id, true);
  };

  return (
    <div className="tell">
      <h3>{T.title}</h3>
      <p className="tell-help">{T.help}</p>
      <ul className="tell-list">
        {items.map((it, n) => {
          const told = storage.getItem(toldKey(estate, it.id)) === "1";
          return (
            <li key={it.id}>
              <span className="tell-name">{T.item(n + 1, items.length)}</span>
              <span className={told ? "pill told" : "pill"}>{told ? T.told : T.notTold}</span>
              <span className="tell-actions">
                <button className="secondary" onClick={() => void send(it.id)}>
                  {T.button}
                </button>
                {told && (
                  <button className="link" onClick={() => mark(it.id, false)}>
                    {T.undo}
                  </button>
                )}
              </span>
              {copied === it.id && (
                <span className="tell-copied" role="status">
                  {T.copied}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
