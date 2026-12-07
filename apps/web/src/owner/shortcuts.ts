import { useEffect, useRef } from "react";

export type Shortcut = "checkin" | "new" | "help";

interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  target: EventTarget | null;
}

/** True when the key press is someone typing, not a shortcut. */
function typing(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.closest !== "function") return false;
  return !!el.closest("input, textarea, select, [contenteditable=''], [contenteditable='true'], dialog[open]");
}

/** The dashboard's keyboard shortcuts: C check in, N new valuable, ? help. */
export function shortcutFor(e: KeyLike): Shortcut | undefined {
  if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return undefined;
  if (e.key === "c" || e.key === "C") return "checkin";
  if (e.key === "n" || e.key === "N") return "new";
  if (e.key === "?") return "help";
  return undefined;
}

export function useShortcuts(on: (s: Shortcut) => boolean) {
  const handler = useRef(on);
  handler.current = on;
  useEffect(() => {
    const listen = (e: KeyboardEvent) => {
      const s = shortcutFor(e);
      if (s && handler.current(s)) e.preventDefault();
    };
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);
}
