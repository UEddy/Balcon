/**
 * After `vite build`: renders the landing page to HTML and puts it in
 * dist/index.html, so a phone shows the hero on the first paint instead of
 * waiting for the JavaScript. On every other path index.html hides this copy
 * and the app renders as before.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const MARK = "<!--prerender-->";

// The page reads the path and the motion setting while rendering; on the server it is "/" with motion on.
globalThis.window = {
  location: { pathname: "/" },
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
};

const vite = await createServer({ root, logLevel: "error", appType: "custom", server: { middlewareMode: true, hmr: false } });
try {
  const { render } = await vite.ssrLoadModule("/src/prerender.tsx");
  const html = render();
  const file = `${root}dist/index.html`;
  const page = readFileSync(file, "utf8");
  if (!page.includes(MARK)) throw new Error("dist/index.html has no prerender mark");
  writeFileSync(file, page.replace(MARK, html));
  console.log(`prerendered / (${html.length} characters)`);
} finally {
  await vite.close();
  delete globalThis.window;
}
