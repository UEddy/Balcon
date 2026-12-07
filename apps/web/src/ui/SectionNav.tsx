import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";

export type NavIcon = "valuables" | "checkin" | "heirs" | "payments" | "settings" | "find" | "prove" | "receive";

const ICONS: Record<NavIcon, ReactNode> = {
  valuables: (
    <>
      <rect x="3.5" y="7" width="17" height="12.5" rx="2.5" />
      <path d="M8.5 7V5.5a1.5 1.5 0 0 1 1.5-1.5h4a1.5 1.5 0 0 1 1.5 1.5V7M3.5 12h17" />
    </>
  ),
  checkin: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="m8.2 12.2 2.6 2.6 5-5.3" />
    </>
  ),
  heirs: (
    <>
      <circle cx="12" cy="8.5" r="3.5" />
      <path d="M5 19.5c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5" />
    </>
  ),
  payments: (
    <>
      <rect x="3.5" y="6" width="17" height="12" rx="2.5" />
      <path d="M3.5 10h17M7 14.5h3" />
    </>
  ),
  settings: (
    <>
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
    </>
  ),
  find: (
    <>
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="m15 15 5 5" />
    </>
  ),
  prove: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="2.5" />
      <circle cx="9.5" cy="11" r="2" />
      <path d="M6.8 16c.5-1.4 1.5-2.1 2.7-2.1s2.2.7 2.7 2.1M14.5 10h3M14.5 13h3" />
    </>
  ),
  receive: (
    <>
      <path d="M12 4v10M7.5 9.5 12 14l4.5-4.5" />
      <path d="M4.5 14.5v3a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3" />
    </>
  ),
};

export interface NavItem {
  id: string;
  label: string;
  icon: NavIcon;
  /** A page of its own (the owner dashboard); without it the link goes to a section of this page. */
  href?: string;
}

/**
 * In-page navigation for /app and /heir. One list of links to the page's
 * sections: a left sidebar on wide screens, a tab bar along the bottom on
 * phones (CSS decides; tabsOnly has no sidebar). The link for the section in view is marked current.
 * With `current` set, each item is a page of its own: the given one is marked
 * current and onNavigate opens the others in place.
 */
export function SectionNav({
  items,
  label,
  footer,
  tabsOnly,
  current: page,
  onNavigate,
}: {
  items: NavItem[];
  label: string;
  footer?: ReactNode;
  tabsOnly?: boolean;
  current?: string;
  onNavigate?: (e: MouseEvent<HTMLAnchorElement>, href: string) => void;
}) {
  const [inView, setCurrent] = useState(items[0]?.id);
  const current = page ?? inView;
  const pages = page !== undefined;
  // A tapped link stays current while the page scrolls to it, even if a short
  // page cannot bring that section up to the reading line.
  const pinned = useRef(0);
  const ids = items.map((i) => i.id).join(" ");

  useEffect(() => {
    if (pages || typeof IntersectionObserver === "undefined") return;
    // The current section is the first, in page order, that crosses a line a
    // third of the way down the screen. Side-by-side panels resolve to the first.
    const order = ids.split(" ");
    const inView = new Set<string>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) inView.add(e.target.id);
          else inView.delete(e.target.id);
        }
        const first = order.find((id) => inView.has(id));
        if (first && Date.now() > pinned.current) setCurrent(first);
      },
      { rootMargin: "-33% 0px -66% 0px" },
    );
    for (const id of order) {
      const el = document.getElementById(id);
      if (el) io.observe(el);
    }
    return () => io.disconnect();
  }, [ids, pages]);

  return (
    <nav className={tabsOnly ? "section-nav tabs-only" : "section-nav"} aria-label={label}>
      <ul>
        {items.map((i) => (
          <li key={i.id}>
            <a
              href={i.href ?? `#${i.id}`}
              aria-current={current === i.id ? (pages ? "page" : "location") : undefined}
              onClick={(e) => {
                if (i.href && onNavigate) return onNavigate(e, i.href);
                pinned.current = Date.now() + 1200;
                setCurrent(i.id);
              }}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                {ICONS[i.icon]}
              </svg>
              <span>{i.label}</span>
            </a>
          </li>
        ))}
      </ul>
      {footer && <div className="section-nav-foot">{footer}</div>}
    </nav>
  );
}
