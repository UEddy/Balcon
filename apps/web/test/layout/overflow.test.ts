/**
 * Layout check in a real browser: at 360 px wide, nothing on /, /app, /heir
 * or /judges may reach past the screen's edges (text in a box that scrolls
 * sideways, such as a code block, is allowed). Runs against the built site
 * (npm run build first) with Chrome, driven over the DevTools protocol, so it
 * needs no extra package. Chrome comes from CHROME_PATH or the PATH
 * (google-chrome, chromium); without Chrome the test fails rather than skips.
 */
import { spawn, execFileSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { preview, type PreviewServer } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const PAGES = ["/", "/app", "/heir", "/judges"];
const WIDTH = 360;

/** Every element (not inside a sideways-scrolling box) that reaches past the screen, and the page's own width. */
// Measured against the fixed width, not innerWidth: on a phone, content that
// is too wide makes the browser lay the whole page out wider instead.
const CHECK = `(() => {
  const iw = ${WIDTH}, out = [];
  if (innerWidth !== iw) out.push("page is laid out " + innerWidth + " px wide");
  const inScroller = (e) => { for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) if (getComputedStyle(a).overflowX !== "visible") return true; return false; };
  if (document.documentElement.scrollWidth > iw) out.push("page is " + document.documentElement.scrollWidth + " px wide");
  for (const e of document.querySelectorAll("body *")) {
    const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
    if (!r.width || !r.height || cs.visibility === "hidden" || cs.position === "fixed") continue;
    if ((r.right > iw + 0.5 || r.left < -0.5) && !inScroller(e)) out.push(e.tagName.toLowerCase() + "." + String(e.className).trim().split(/\\s+/).join(".") + " spans " + Math.round(r.left) + " to " + Math.round(r.right));
  }
  return JSON.stringify(out.slice(0, 20));
})()`;

function findChrome(): string {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  for (const name of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"]) {
    try {
      return execFileSync("which", [name], { encoding: "utf8" }).trim();
    } catch {
      // not on PATH
    }
  }
  throw new Error("No Chrome found: set CHROME_PATH or put google-chrome or chromium on the PATH.");
}

/** A minimal DevTools protocol client over the browser's WebSocket. */
class Cdp {
  private id = 0;
  private pending = new Map<number, { resolve: (v: Record<string, unknown>) => void; reject: (e: Error) => void }>();
  private listeners: ((method: string, params: Record<string, unknown>, sessionId?: string) => void)[] = [];
  constructor(private ws: WebSocket) {
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data)) as { id?: number; result?: Record<string, unknown>; error?: { message: string }; method?: string; params?: Record<string, unknown>; sessionId?: string };
      if (msg.id !== undefined) {
        const p = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) p?.reject(new Error(msg.error.message));
        else p?.resolve(msg.result ?? {});
      } else if (msg.method) this.listeners.forEach((l) => l(msg.method!, msg.params ?? {}, msg.sessionId));
    });
  }
  send(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<Record<string, unknown>> {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params, sessionId }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  on(l: (method: string, params: Record<string, unknown>, sessionId?: string) => void) {
    this.listeners.push(l);
  }
}

let server: PreviewServer;
let chrome: ChildProcess;
let cdp: Cdp;
let profile: string;

beforeAll(async () => {
  if (!existsSync(join(ROOT, "dist/index.html"))) throw new Error("Build the site first: npm run build -w apps/web");
  server = await preview({ root: ROOT, logLevel: "error", preview: { port: 0, host: "127.0.0.1" } });
  profile = mkdtempSync(join(tmpdir(), "balcon-layout-"));
  chrome = spawn(findChrome(), ["--headless=new", "--no-sandbox", "--disable-gpu", "--no-first-run", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  const wsUrl = await new Promise<string>((resolve, reject) => {
    let err = "";
    chrome.stderr!.on("data", (d: Buffer) => {
      err += d.toString();
      const m = /DevTools listening on (ws:\/\/\S+)/.exec(err);
      if (m) resolve(m[1]!);
    });
    chrome.on("exit", (code) => reject(new Error(`Chrome exited (${code}): ${err.slice(0, 400)}`)));
  });
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve);
    ws.addEventListener("error", reject);
  });
  cdp = new Cdp(ws);
}, 60_000);

afterAll(async () => {
  if (chrome && chrome.exitCode === null) {
    const exited = new Promise((resolve) => chrome!.once("exit", resolve));
    chrome.kill();
    await exited;
  }
  await server?.close();
  // Chrome's helper processes can still be writing to the profile after it exits;
  // removing the temporary profile is best effort and never fails the run.
  try {
    if (profile) rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  } catch {
    // left for the OS to clear from the temp folder
  }
});

async function overflowAt(path: string, scheme: "light" | "dark"): Promise<string[]> {
  const { targetId } = (await cdp.send("Target.createTarget", { url: "about:blank" })) as { targetId: string };
  const { sessionId } = (await cdp.send("Target.attachToTarget", { targetId, flatten: true })) as { sessionId: string };
  try {
    const s = (m: string, p: Record<string, unknown> = {}) => cdp.send(m, p, sessionId);
    // The API is not running here: config gets test values, everything else a 404.
    cdp.on((method, params, sid) => {
      if (sid !== sessionId || method !== "Fetch.requestPaused") return;
      const url = String((params.request as { url: string }).url);
      const body = url.endsWith("/api/config")
        ? JSON.stringify({ network: "testnet", executor: "4rEDDR5GGbEbZu5x4PcW6ZYrHtK7rCB5mXLqRpaQeVHWHwQhSU", moduleRef: "ff".repeat(32), setupFeeMicroCcd: "1000000000", yearlyFeeMicroCcd: "500000000", notesPublicKeyHex: "04" })
        : "{}";
      void s("Fetch.fulfillRequest", {
        requestId: params.requestId,
        responseCode: url.endsWith("/api/config") ? 200 : 404,
        responseHeaders: [{ name: "Content-Type", value: "application/json" }],
        body: Buffer.from(body).toString("base64"),
      });
    });
    await s("Fetch.enable", { patterns: [{ urlPattern: "*/api/*" }] });
    await s("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: 800, deviceScaleFactor: 1, mobile: true });
    await s("Emulation.setTouchEmulationEnabled", { enabled: true });
    await s("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }, { name: "prefers-reduced-motion", value: "reduce" }] });
    await s("Page.enable");
    const loaded = new Promise<void>((resolve) => cdp.on((m, _p, sid) => sid === sessionId && m === "Page.loadEventFired" && resolve()));
    await s("Page.navigate", { url: new URL(path, server.resolvedUrls!.local[0]).href });
    await loaded;
    // React renders after load; give it a moment, then wait for fonts.
    await new Promise((r) => setTimeout(r, 800));
    await s("Runtime.evaluate", { expression: "document.fonts.ready.then(() => true)", awaitPromise: true });
    const res = (await s("Runtime.evaluate", { expression: CHECK, returnByValue: true })) as { result: { value: string } };
    return JSON.parse(res.result.value) as string[];
  } finally {
    await cdp.send("Target.closeTarget", { targetId });
  }
}

describe(`nothing reaches past the screen at ${WIDTH} px`, () => {
  for (const path of PAGES) {
    for (const scheme of ["light", "dark"] as const) {
      it(`${path} (${scheme})`, async () => {
        expect(await overflowAt(path, scheme)).toEqual([]);
      }, 60_000);
    }
  }
});
