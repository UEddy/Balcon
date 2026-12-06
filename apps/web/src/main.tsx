import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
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

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Shell>
      <Page />
    </Shell>
  </StrictMode>,
);
