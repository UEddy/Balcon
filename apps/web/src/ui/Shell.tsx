import type { ReactNode } from "react";
import { COPY } from "../copy";
import { Mark } from "./Mark";

const LINKS: { href: string; label: string; optional?: boolean }[] = [
  { href: "/app", label: COPY.nav.dashboard },
  { href: "/heir", label: COPY.nav.heir },
  { href: "/judges", label: COPY.nav.judges, optional: true },
];

/** Header, page and footer, the same on every page. */
export function Shell({ children }: { children: ReactNode }) {
  const path = window.location.pathname;
  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-inner">
          <a className="brand" href="/" aria-label={COPY.nav.home}>
            <Mark />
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
