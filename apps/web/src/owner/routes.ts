/**
 * The owner dashboard's own URLs: one view per address under /app, and the
 * first-run setup, one step per address under /app/setup.
 */
import { useEffect, useState } from "react";

export const VIEWS = ["valuables", "checkin", "heirs", "payments", "settings"] as const;
export type View = (typeof VIEWS)[number];
export const STEPS = ["payment", "timing", "valuables", "review"] as const;
export type Step = (typeof STEPS)[number];

export type Route = { kind: "home" } | { kind: "view"; view: View } | { kind: "setup"; step: Step };

const BASE = "/app";

export function parseRoute(pathname: string): Route {
  const parts = pathname.replace(/\/+$/, "").split("/").filter(Boolean);
  if (parts[0] !== "app" || parts.length === 1) return { kind: "home" };
  if (parts[1] === "setup") {
    const step = (STEPS as readonly string[]).includes(parts[2] ?? "") ? (parts[2] as Step) : "payment";
    return { kind: "setup", step };
  }
  if (parts.length === 2 && (VIEWS as readonly string[]).includes(parts[1]!)) return { kind: "view", view: parts[1] as View };
  return { kind: "home" };
}

export function routePath(r: Route): string {
  switch (r.kind) {
    case "home":
      return BASE;
    case "view":
      return `${BASE}/${r.view}`;
    case "setup":
      return `${BASE}/setup/${r.step}`;
  }
}

const CHANGE = "balcon:route";

/** Goes to a dashboard address without reloading the page. */
export function navigate(path: string, opts: { replace?: boolean } = {}): void {
  if (path === window.location.pathname) return;
  if (opts.replace) window.history.replaceState(null, "", path);
  else window.history.pushState(null, "", path);
  window.dispatchEvent(new Event(CHANGE));
  if (!opts.replace) window.scrollTo({ top: 0 });
}

/** The current route, following back and forward. */
export function useRoute(): Route {
  const [path, setPath] = useState(() => window.location.pathname);
  useEffect(() => {
    const update = () => setPath(window.location.pathname);
    window.addEventListener("popstate", update);
    window.addEventListener(CHANGE, update);
    return () => {
      window.removeEventListener("popstate", update);
      window.removeEventListener(CHANGE, update);
    };
  }, []);
  return parseRoute(path);
}

/** For a link's onClick: navigates in place unless the person asked for a new tab or window. */
export function followLink(e: { preventDefault(): void; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; button: number }, path: string): void {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  navigate(path);
}
