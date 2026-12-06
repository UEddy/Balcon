/** The app itself: the page for the current path inside the shared Shell. Loaded by main.tsx. */
import { StrictMode, Suspense, lazy, startTransition } from "react";
import { createRoot } from "react-dom/client";
import { LandingPage } from "./landing/LandingPage";
import { JudgesPage } from "./judges/JudgesPage";
import { Shell } from "./ui/Shell";
import { COPY } from "./copy";

const WalletRoutes = lazy(() => import("./walletRoutes"));
const WALLET_PATHS = new Set(["/app", "/heir", "/idtest", "/agent"]);

const path = window.location.pathname.replace(/\/+$/, "") || "/";

function Page() {
  if (path === "/judges") return <JudgesPage />;
  if (WALLET_PATHS.has(path)) {
    return (
      <Suspense fallback={<main aria-busy="true"><p>{COPY.loading}</p></main>}>
        <WalletRoutes path={path as "/app"} />
      </Suspense>
    );
  }
  return <LandingPage />;
}

// The first render runs as a transition, so React renders in short slices
// and yields to the browser between them instead of one long task.
const root = createRoot(document.getElementById("root")!);
startTransition(() => {
  root.render(
    <StrictMode>
      <Shell>
        <Page />
      </Shell>
    </StrictMode>,
  );
});
