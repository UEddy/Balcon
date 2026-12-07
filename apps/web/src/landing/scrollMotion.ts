/**
 * Scroll motion for the landing page. Nothing here runs under
 * prefers-reduced-motion, and the page's static state is always the final frame.
 *
 * Two parts:
 * - Section reveals and the progress line. Where the browser supports CSS
 *   scroll-driven animations, CSS does these alone. Where it does not, an
 *   IntersectionObserver marks each section once as it enters, and the
 *   progress line follows the scroll in one requestAnimationFrame per frame
 *   (one rect read, one transform write).
 * - One-time moments in every browser: headings reveal line by line (the
 *   heading measures its own lines), the
 *   shift cards and trust rows enter one after another, the prices count up,
 *   section 04 plays its handover, and each section's drawing appears
 *   through the loop's circle. An IntersectionObserver adds "in" once;
 *   CSS does the rest with transform and opacity.
 */
export function startScrollMotion(root: HTMLElement): () => void {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return () => {};
  const stops: (() => void)[] = [startOnce(root)];
  if (!(typeof CSS !== "undefined" && CSS.supports("animation-timeline: view()"))) stops.push(startFallback(root));
  return () => stops.forEach((s) => s());
}

function startOnce(root: HTMLElement): () => void {
  const counters: (() => void)[] = [];
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const el = e.target as HTMLElement;
        el.classList.add("in");
        io.unobserve(el);
        if (el.dataset.count) counters.push(countUp(el, el.dataset.count));
      }
    },
    { rootMargin: "0px 0px -15% 0px" },
  );
  // Anything already on screen when this starts (the page arrives
  // prerendered) stays as it is: it is marked done before the hidden start
  // state applies, so nothing that was painted disappears.
  const targets = root.querySelectorAll<HTMLElement>("h2.split, .stagger, .handover, [data-count], .chapter .aside .disc");
  targets.forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.top < window.innerHeight && r.bottom > 0) el.classList.add("in");
    else io.observe(el);
  });
  root.classList.add("motion-once");

  return () => {
    io.disconnect();
    counters.forEach((stop) => stop());
    root.classList.remove("motion-once");
  };
}

/** Counts "1,000 CCD" up from 0 over 900 ms in the overlay; the exact text stays underneath. */
function countUp(el: HTMLElement, value: string): () => void {
  const live = el.querySelector<HTMLElement>(".count-live");
  const m = /^([\d,]+)(.*)$/.exec(value);
  if (!live || !m) return () => {};
  const target = Number(m[1]!.replace(/,/g, ""));
  const rest = m[2]!;
  const fmt = new Intl.NumberFormat("en-US");
  const start = performance.now();
  el.classList.add("counting");
  let frame = 0;
  const tick = (now: number) => {
    const t = Math.min(1, (now - start) / 900);
    const eased = 1 - Math.pow(1 - t, 3);
    live.textContent = fmt.format(Math.round(target * eased)) + rest;
    if (t < 1) frame = requestAnimationFrame(tick);
    else el.classList.remove("counting");
  };
  frame = requestAnimationFrame(tick);
  return () => {
    cancelAnimationFrame(frame);
    el.classList.remove("counting");
  };
}

function startFallback(root: HTMLElement): () => void {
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
  // As in startOnce: sections already on screen stay shown.
  root.querySelectorAll<HTMLElement>(".reveal").forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.top < window.innerHeight && r.bottom > 0) el.classList.add("in");
    else io.observe(el);
  });
  root.classList.add("js-motion");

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
    root.classList.remove("js-motion");
    window.removeEventListener("scroll", onScroll);
    if (frame) cancelAnimationFrame(frame);
  };
}
