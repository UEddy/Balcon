import { useEffect, useState, type ReactNode } from "react";
import { COPY } from "../copy";
import { applyTheme, currentTheme, type Theme } from "./theme";

const LINKS: { href: string; label: string; optional?: boolean }[] = [
  { href: "/app", label: COPY.nav.dashboard },
  { href: "/heir", label: COPY.nav.heir },
  { href: "/judges", label: COPY.nav.judges, optional: true },
];

/** The mark draws itself once per visit, on the first page that loads. */
const DRAWN_KEY = "balcon-mark-drawn";
const drawMark = (() => {
  try {
    if (sessionStorage.getItem(DRAWN_KEY)) return false;
    sessionStorage.setItem(DRAWN_KEY, "1");
  } catch {
    // Storage blocked: draw on every load rather than never.
  }
  return true;
})();

/** The loop mark from the icon, without its tile, sized to the wordmark's cap height. */
function BrandMark() {
  return (
    <svg className={drawMark ? "mark draw" : "mark"} viewBox="3.5 13.5 57 33" aria-hidden="true" focusable="false">
      <path className="m-lead" pathLength={1} d="M6 44 H12 C22 44 30 38 30 28 C30 20 24 16 19 16 C13 16 9 21 9 27 C9 37 18 44 28 44" />
      <path className="m-tail" pathLength={1} d="M28 44 H58" />
    </svg>
  );
}

function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(currentTheme);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const follow = () => {
      if (!document.documentElement.dataset.theme) setTheme(mq.matches ? "dark" : "light");
    };
    mq.addEventListener("change", follow);
    return () => mq.removeEventListener("change", follow);
  }, []);
  const next: Theme = theme === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      className="theme-toggle"
      aria-label={next === "dark" ? COPY.theme.toDark : COPY.theme.toLight}
      title={next === "dark" ? COPY.theme.toDark : COPY.theme.toLight}
      onClick={() => {
        const swap = () => {
          applyTheme(next);
          setTheme(next);
        };
        // A short cross-fade between themes where the browser can do it.
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (!reduced && typeof document.startViewTransition === "function") document.startViewTransition(swap);
        else swap();
      }}
    >
      <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
        <circle cx="10" cy="10" r="7" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="M10 3 A7 7 0 0 1 10 17 Z" fill="currentColor" />
      </svg>
    </button>
  );
}

/** Header with the mark and wordmark, the page, and the footer, the same on every page. */
export function Shell({ children }: { children: ReactNode }) {
  const path = window.location.pathname;
  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-inner">
          <a className="brand" href="/" aria-label={COPY.nav.home}>
            <BrandMark />
            Balcon
          </a>
          <span className="net">{COPY.nav.testnet}</span>
          <nav className="nav" aria-label={COPY.nav.label}>
            {LINKS.map((l) => (
              <a key={l.href} href={l.href} className={l.optional ? "optional" : undefined} aria-current={path === l.href ? "page" : undefined}>
                {l.label}
              </a>
            ))}
          </nav>
          <ThemeToggle />
        </div>
      </header>
      {children}
      <footer className="footer">
        <div className="footer-inner">
          <span>{COPY.footer.testnet}</span>
          <span>
            <a href="/judges">{COPY.nav.judges}</a> · <a href="https://github.com/UEddy/Balcon">{COPY.footer.source}</a>
          </span>
        </div>
      </footer>
    </div>
  );
}
