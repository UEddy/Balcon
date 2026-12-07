/** The app itself: the page for the current path inside the shared Shell. Loaded by main.tsx. */
import { StrictMode, Suspense, lazy, startTransition } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { LandingPage } from "./landing/LandingPage";
import { JudgesPage } from "./judges/JudgesPage";
import { Shell } from "./ui/Shell";
import { COPY } from "./copy";

const WalletRoutes = lazy(() => import("./walletRoutes"));
const WALLET_PATHS = new Set(["/app", "/heir", "/idtest", "/agent"]);

const path = window.location.pathname.replace(/\/+$/, "") || "/";
// Every address under /app is the owner dashboard (one view each).
const walletPath = path.startsWith("/app/") ? "/app" : path;

function Page() {
  if (path === "/judges") return <JudgesPage />;
  if (WALLET_PATHS.has(walletPath)) {
    return (
      <Suspense fallback={<main aria-busy="true"><p>{COPY.loading}</p></main>}>
        <WalletRoutes path={walletPath as "/app"} />
      </Suspense>
    );
  }
  return <LandingPage />;
}

const tree = (
  <StrictMode>
    <Shell>
      <Page />
    </Shell>
  </StrictMode>
);
const el = document.getElementById("root")!;

if (path === "/" && el.firstElementChild) {
  // The landing page arrived prerendered (scripts/prerender.mjs), so it is
  // already on screen: React takes over the same markup instead of replacing it.
  hydrateRoot(el, tree);
} else {
  // Any other page: drop the prerendered landing page (hidden by index.html
  // until now), then render. The first render runs as a transition, so React
  // renders in short slices and yields to the browser between them.
  el.textContent = "";
  document.documentElement.dataset.booted = "1";
  const root = createRoot(el);
  startTransition(() => root.render(tree));
}
