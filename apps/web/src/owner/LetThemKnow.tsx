import { useEffect, useState } from "react";
import { COPY, errorText } from "../copy";
import { ok, type Api } from "../estate/api";
import type { EstateRef } from "../estate/flows";
import { claimLinkPath } from "../heir/claimLink";

const T = COPY.letThemKnow;

/** Told or not, per valuable or backup heir: kept in this browser only, never sent to Balcon's server. */
export const toldKey = (estate: EstateRef, itemId: number) => `balcon-told:${estate.index}:${estate.subindex}:${itemId}`;
const backupToldKey = (estate: EstateRef, commitmentHex: string) => `balcon-told:${estate.index}:${estate.subindex}:b:${commitmentHex.slice(0, 16)}`;

/** The message the owner sends without Telegram: it says the heir was named, never what or how much. */
export function letThemKnowMessage(origin: string, estate: EstateRef, itemId: number): { text: string; url: string } {
  return { text: T.message, url: new URL(claimLinkPath(estate, itemId), origin).toString() };
}

/** A one-time link that opens Balcon's Telegram bot; pressing Start connects that chat to this heir. */
export async function heirTelegramLink(api: Api, estate: EstateRef, commitmentHex: string): Promise<{ text: string; url: string }> {
  const { url } = ok<{ url: string }>(await api.post(`/api/estates/${estate.index}/${estate.subindex}/telegram/heir-link`, { commitmentHex }));
  return { text: T.messageTelegram, url };
}

/** Backup heirs the owner chose, read from the public fallback records (commitments only). */
export function backupHeirs(fallbacks: { heir: string; record: string }[]): { commitmentHex: string; forHeir: string }[] {
  const out: { commitmentHex: string; forHeir: string }[] = [];
  for (const f of fallbacks) {
    try {
      const r = JSON.parse(f.record) as { ifDeclined?: { kind?: string; commitment?: string } };
      if (r.ifDeclined?.kind === "backup" && r.ifDeclined.commitment && !out.some((b) => b.commitmentHex === r.ifDeclined!.commitment)) out.push({ commitmentHex: r.ifDeclined.commitment, forHeir: f.heir });
    } catch {
      // Not a record this version reads.
    }
  }
  return out;
}

interface Row {
  key: string;
  name: string;
  commitmentHex: string;
  itemId?: number;
}

/**
 * "Let them know", optional and per saved valuable, and per backup heir. With
 * Balcon's Telegram bot on, the link connects the heir's Telegram to their
 * slot, so Balcon can tell them if anything is ever left to them; otherwise
 * it is the claim link. Opens the phone's share sheet where there is one;
 * otherwise copies the message and link.
 */
export function LetThemKnow({
  api,
  estate,
  items,
  telegramBot,
  storage = localStorage,
}: {
  api: Api;
  estate: EstateRef;
  items: { id: number; nomineeCommitmentHex: string }[];
  telegramBot?: string | null | undefined;
  storage?: Storage;
}) {
  const [, redraw] = useState(0);
  const [copied, setCopied] = useState<string>();
  const [manual, setManual] = useState<{ key: string; text: string }>();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState("");
  const [backups, setBackups] = useState<{ commitmentHex: string; forHeir: string }[]>([]);

  useEffect(() => {
    if (!telegramBot) return;
    void api.get(`/api/estates/${estate.index}/${estate.subindex}/fallbacks`).then((r) => r.status === 200 && setBackups(backupHeirs((r.body as { fallbacks: { heir: string; record: string }[] }).fallbacks)));
  }, [telegramBot, estate.index, estate.subindex]);

  if (items.length === 0) return null;

  const rows: Row[] = [
    ...items.map((it, n) => ({ key: toldKey(estate, it.id), name: T.item(n + 1, items.length), commitmentHex: it.nomineeCommitmentHex, itemId: it.id })),
    ...backups.map((b) => {
      const n = items.findIndex((i) => i.nomineeCommitmentHex === b.forHeir);
      return { key: backupToldKey(estate, b.commitmentHex), name: T.backupItem(n + 1), commitmentHex: b.commitmentHex };
    }),
  ];

  const mark = (key: string, told: boolean) => {
    if (told) storage.setItem(key, "1");
    else storage.removeItem(key);
    redraw((n) => n + 1);
  };

  const send = async (row: Row) => {
    setError("");
    setManual(undefined);
    setBusy(row.key);
    let message: { text: string; url: string };
    try {
      message = telegramBot ? await heirTelegramLink(api, estate, row.commitmentHex) : letThemKnowMessage(location.origin, estate, row.itemId ?? 0);
    } catch (e) {
      setError(errorText(e));
      setBusy(undefined);
      return;
    }
    setBusy(undefined);
    const { text, url } = message;
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ text, url });
        mark(row.key, true);
      } catch (e) {
        // Closing the share sheet is not an error, and leaves the heir marked as not told.
        if ((e as Error).name !== "AbortError") setManual({ key: row.key, text: `${text} ${url}` });
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(`${text} ${url}`);
      setCopied(row.key);
      mark(row.key, true);
    } catch {
      setManual({ key: row.key, text: `${text} ${url}` });
    }
  };

  return (
    <div className="tell">
      <h3>{T.title}</h3>
      <p className="tell-help">{telegramBot ? T.helpTelegram : T.help}</p>
      <ul className="tell-list">
        {rows
          .filter((r) => r.itemId !== undefined || telegramBot)
          .map((r) => {
            const told = storage.getItem(r.key) === "1";
            return (
              <li key={r.key}>
                <span className="tell-name">{r.name}</span>
                <span className={told ? "pill told" : "pill"}>{told ? T.told : T.notTold}</span>
                <span className="tell-actions">
                  <button className="secondary" disabled={busy === r.key} onClick={() => void send(r)}>
                    {T.button}
                  </button>
                  {told && (
                    <button className="link" onClick={() => mark(r.key, false)}>
                      {T.undo}
                    </button>
                  )}
                </span>
                {copied === r.key && (
                  <span className="tell-copied" role="status">
                    {T.copied}
                  </span>
                )}
                {manual?.key === r.key && (
                  <label className="tell-manual">
                    {T.manual}
                    <textarea readOnly rows={3} value={manual.text} onFocus={(e) => e.currentTarget.select()} />
                    <button className="link" onClick={() => mark(r.key, true)}>
                      {T.markTold}
                    </button>
                  </label>
                )}
              </li>
            );
          })}
      </ul>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

/** The owner's own reminders before each check-in deadline, on Telegram. */
export function TelegramReminders({ api, estate }: { api: Api; estate: EstateRef }) {
  const R = COPY.reminders;
  const [url, setUrl] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const get = async () => {
    setError("");
    setBusy(true);
    try {
      setUrl(ok<{ url: string }>(await api.post(`/api/estates/${estate.index}/${estate.subindex}/telegram/owner-link`, {})).url);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="reminders">
      <p>{R.intro}</p>
      {url ? (
        <p>
          <a className="button" href={url} target="_blank" rel="noopener noreferrer">
            {R.open}
          </a>{" "}
          <small>{R.pressStart}</small>
        </p>
      ) : (
        <button className="secondary" disabled={busy} onClick={() => void get()}>
          {R.button}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
