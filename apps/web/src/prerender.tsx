/** Build only: the landing page as HTML, so it shows on the first paint. Used by scripts/prerender.mjs. */
import { StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { LandingPage } from "./landing/LandingPage";
import { Shell } from "./ui/Shell";

export function render(): string {
  return renderToString(
    <StrictMode>
      <Shell>
        <LandingPage />
      </Shell>
    </StrictMode>,
  );
}
