/**
 * Scroll motion for the landing page. Where the browser supports CSS
 * scroll-driven animations, CSS does everything and this does nothing. Where
 * it does not, an IntersectionObserver marks each section once as it enters,
 * and the progress line follows the scroll in one requestAnimationFrame per
 * frame (one rect read, one transform write). Nothing runs under
 * prefers-reduced-motion.
 */
export function startScrollMotion(root: HTMLElement): () => void {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const cssDriven = typeof CSS !== "undefined" && CSS.supports("animation-timeline: view()");
  if (reduced || cssDriven) return () => {};

  root.classList.add("js-motion");
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.add("in");
        io.unobserve(e.target);
      }
    },
    { rootMargin: "0px 0px -12% 0px" },
  );
  root.querySelectorAll(".reveal").forEach((el) => io.observe(el));

  const track = root.querySelector<HTMLElement>(".chapters");
  const fill = root.querySelector<HTMLElement>(".progress-fill");
  let frame = 0;
  const update = () => {
    frame = 0;
    if (!track || !fill) return;
    const r = track.getBoundingClientRect();
    const span = r.height - window.innerHeight;
    const p = span > 0 ? Math.min(1, Math.max(0, -r.top / span)) : r.top < 0 ? 1 : 0;
    fill.style.transform = `scaleY(${p.toFixed(4)})`;
  };
  const onScroll = () => {
    if (!frame) frame = requestAnimationFrame(update);
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  update();
  return () => {
    io.disconnect();
    window.removeEventListener("scroll", onScroll);
    if (frame) cancelAnimationFrame(frame);
  };
}
