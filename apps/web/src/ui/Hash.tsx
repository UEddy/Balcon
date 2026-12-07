import { useEffect, useRef, useState } from "react";
import { COPY } from "../copy";

/** First 8 and last 8 characters, so a long hash fits a phone screen. */
export function shortHash(full: string): string {
  return full.length > 20 ? `${full.slice(0, 8)}…${full.slice(-8)}` : full;
}

/**
 * A shortened hash linking to the explorer, never wrapped, and an icon button
 * (44 px target) that copies the full value. The button's label says what it
 * copies; "Copied" shows beside it for a moment and is announced.
 */
export function Hash({ value, href, label }: { value: string; href: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }
  return (
    <span className="hash">
      <a href={href} title={value}>
        <code>{shortHash(value)}</code>
      </a>
      <button type="button" className="copy-icon" onClick={copy} aria-label={label} title={label}>
        <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
          <rect x="7" y="7" width="10" height="10" rx="2" />
          <path d="M13 4.5 V4.5 A1.5 1.5 0 0 0 11.5 3 H4.5 A1.5 1.5 0 0 0 3 4.5 V11.5 A1.5 1.5 0 0 0 4.5 13" />
        </svg>
      </button>
      <span className="copied" role="status">
        {copied ? COPY.copyHash.done : ""}
      </span>
    </span>
  );
}
