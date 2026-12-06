import { useState } from "react";
import { COPY } from "../copy";

/** First 8 and last 8 characters, so a long hash fits a phone screen. */
export function shortHash(full: string): string {
  return full.length > 20 ? `${full.slice(0, 8)}…${full.slice(-8)}` : full;
}

/** A shortened hash linking to the explorer, with a button that copies the full value. */
export function Hash({ value, href }: { value: string; href: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }
  return (
    <span className="hash">
      <a href={href} title={value}>
        <code>{shortHash(value)}</code>
      </a>
      <button type="button" className="copy" onClick={copy} aria-label={COPY.copyHash.label}>
        {copied ? COPY.copyHash.done : COPY.copyHash.copy}
      </button>
    </span>
  );
}
