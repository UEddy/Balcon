/**
 * A short, in-memory log of WalletConnect proposals and their answers, for
 * debugging a pairing. It holds chains, methods, events, counts and error messages only:
 * never the pairing link (it carries the session's symmetric key), a session
 * topic or an account address.
 */
type Listener = () => void;

const MAX = 50;
let lines: readonly string[] = [];
const listeners = new Set<Listener>();

export const wcLog = {
  push(line: string): void {
    lines = [...lines.slice(-(MAX - 1)), `${new Date().toISOString().slice(11, 19)} ${line}`];
    for (const l of listeners) l();
  },
  lines: (): readonly string[] => lines,
  subscribe(l: Listener): () => void {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  clear(): void {
    lines = [];
    for (const l of listeners) l();
  },
};

/** Never let a pairing link, topic, key or account into the log. */
export function scrub(text: string): string {
  return text
    .replace(/wc:[^\s"']+/g, "wc:[link]")
    .replace(/\b[0-9a-f]{32,}\b/gi, "[hex]")
    .replace(/\b[1-9A-HJ-NP-Za-km-z]{50}\b/g, "[account]");
}
