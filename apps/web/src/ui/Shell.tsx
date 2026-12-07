import { useEffect, useState, type ReactNode } from "react";
import { COPY } from "../copy";
import { GetStarted } from "./GetStarted";
import { applyTheme, currentTheme, type Theme } from "./theme";
import { explorerModule } from "../explorer";
import { MODULE_REF } from "../judges/run";

const F = COPY.footer;

/**
 * The loop mark from the icon, without its tile, sized to the wordmark's cap
 * height. The header's mark draws itself on the first page of a visit: a
 * script in index.html decides that before the first paint, so the page and
 * its prerendered copy always agree.
 */
function BrandMark({ draw = false }: { draw?: boolean }) {
  return (
    <svg className={draw ? "mark draw" : "mark"} viewBox="3.5 13.5 57 33" aria-hidden="true" focusable="false">
      <path className="m-lead" pathLength={1} d="M6 44 H12 C22 44 30 38 30 28 C30 20 24 16 19 16 C13 16 9 21 9 27 C9 37 18 44 28 44" />
      <path className="m-tail" pathLength={1} d="M28 44 H58" />
    </svg>
  );
}

function ThemeToggle() {
  // Starts as light, as in the prerendered page, then reads the real theme.
  const [theme, setTheme] = useState<Theme>("light");
  useEffect(() => {
    setTheme(currentTheme());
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
  // Inside the app (owner dashboard, heir page and the rest) the person has already started.
  const showStart = path === "/" || path === "/judges";
  // The owner dashboard is an app: no site footer inside it.
  const inApp = path === "/app" || path.startsWith("/app/");
  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-inner">
          <a className="brand" href="/" aria-label={COPY.nav.home}>
            <BrandMark draw />
            Balcon
          </a>
          <span className="net">{COPY.nav.testnet}</span>
          <nav className="nav" aria-label={COPY.nav.label}>
            <a href="/judges" aria-current={path === "/judges" ? "page" : undefined}>
              {COPY.nav.judges}
            </a>
            {showStart && <GetStarted className="button nav-start" />}
          </nav>
          <ThemeToggle />
        </div>
      </header>
      {children}
      {!inApp && <footer className="footer">
        <div className="footer-inner">
          <div className="footer-brand">
            <a className="brand" href="/" aria-label={COPY.nav.home}>
              <BrandMark />
              Balcon
            </a>
            <p className="footer-line">{F.line}</p>
          </div>
          <nav className="footer-cols" aria-label={F.label}>
            {F.columns.map((c) => (
              <div key={c.title} className="footer-col">
                <h2 className="footer-title">{c.title}</h2>
                <ul>
                  {c.links.map((l) => (
                    <li key={l.label}>
                      <a href={l.href === "contract" ? explorerModule(MODULE_REF) : l.href}>{l.label}</a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
          <div className="footer-base">
            <p>{F.testnet}</p>
            <p>{F.copyright}</p>
          </div>
        </div>
      </footer>}
    </div>
  );
}
