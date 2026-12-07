import { useEffect, useRef, useState } from "react";

export type LoopName = "checkin" | "claim";

const REDUCED = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The theme the page shows now: the saved choice, or the system's. */
function pageTheme(): "light" | "dark" {
  const set = document.documentElement.dataset.theme;
  if (set === "light" || set === "dark") return set;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/**
 * A product loop, rendered from Balcon's own screens (video/ in the repository).
 * Lazy: only the poster loads until the loop is near the screen; it plays while
 * visible and pauses offscreen. Under reduced motion it stays on a still of the
 * finished state. The box has a fixed aspect ratio, so nothing shifts.
 */
export function Loop({ name, label, className }: { name: LoopName; label: string; className?: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [theme, setTheme] = useState<"light" | "dark">(() => (typeof document === "undefined" ? "light" : pageTheme()));
  const [near, setNear] = useState(false);
  const visible = useRef(false);
  const still = typeof window !== "undefined" && REDUCED();

  useEffect(() => {
    const mo = new MutationObserver(() => setTheme(pageTheme()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onScheme = () => setTheme(pageTheme());
    mq.addEventListener("change", onScheme);
    return () => {
      mo.disconnect();
      mq.removeEventListener("change", onScheme);
    };
  }, []);

  useEffect(() => {
    const v = video.current;
    if (!v || still) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e) return;
        visible.current = e.isIntersecting;
        if (e.isIntersecting) {
          setNear(true);
          if (v.src) void v.play().catch(() => {});
        } else v.pause();
      },
      { rootMargin: "120px 0px" },
    );
    io.observe(v);
    return () => io.disconnect();
  }, [still]);

  // Once the source is set (or swapped for the other theme), play if on screen.
  useEffect(() => {
    const v = video.current;
    if (v && near && visible.current && !still) void v.play().catch(() => {});
  }, [near, theme, still]);

  const base = `/loops/${name}-${theme}`;
  return (
    <video
      ref={video}
      className={`loop${className ? ` ${className}` : ""}`}
      poster={still ? `${base}.jpg` : `${base}-first.jpg`}
      src={near && !still ? `${base}.mp4` : undefined}
      muted
      loop
      playsInline
      preload="none"
      aria-label={label}
      width={720}
      height={960}
    />
  );
}
