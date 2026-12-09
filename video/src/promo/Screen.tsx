import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { cancelRender, continueRender, delayRender, IFrame, staticFile } from "remotion";
import { MONO, SANS } from "../theme";

/**
 * One moment of the real Balcon web app. The screens/*.json files hold the
 * app's own rendered markup (apps/web, built and driven in a browser with
 * testnet data), and public/app/app.css is the app's built stylesheet. Each
 * renders in a frame of its captured size, so the app's own layout, media
 * queries and sticky header apply exactly as in a browser.
 */
export interface Snap {
  html: string;
  htmlAttrs: Record<string, string>;
  width: number;
  height: number;
  scrollHeight: number;
}

const FACES = `
@font-face{font-family:"Instrument Serif";src:url("${staticFile("fonts/InstrumentSerif-Regular.woff2")}") format("woff2");font-display:block}
@font-face{font-family:"Instrument Serif";font-style:italic;src:url("${staticFile("fonts/InstrumentSerif-Italic.woff2")}") format("woff2");font-display:block}
@font-face{font-family:"Geist";font-weight:100 900;src:url("${staticFile("fonts/Geist-Variable.woff2")}") format("woff2");font-display:block}
@font-face{font-family:"Geist Mono";font-weight:100 900;src:url("${staticFile("fonts/GeistMono-Variable.woff2")}") format("woff2");font-display:block}
html{scrollbar-width:none}
*,*::before,*::after{transition:none!important;animation:none!important;caret-color:transparent}
`;

function doc(snap: Snap): string {
  const attrs = Object.entries({ ...snap.htmlAttrs, "data-theme": "light" })
    .map(([k, v]) => `${k}="${v.replace(/"/g, "&quot;")}"`)
    .join(" ");
  return `<!doctype html><html ${attrs}><head><meta charset="utf-8"><link rel="stylesheet" href="${staticFile("app/app.css")}"><style>${FACES}</style></head><body>${snap.html}</body></html>`;
}

/** Changes made to the frame's document on every video frame (typing, a click's pressed state). */
export type Edit = (d: Document) => void;

export function Screen({ snap, scroll = 0, edit, style }: { snap: Snap; scroll?: number; edit?: Edit; style?: React.CSSProperties }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const srcDoc = useMemo(() => doc(snap), [snap]);
  const [ready, setReady] = useState(false);
  const [handle] = useState(() => delayRender("Loading an app screen"));

  const apply = () => {
    const w = ref.current?.contentWindow;
    const d = ref.current?.contentDocument;
    if (!w || !d) return;
    edit?.(d);
    w.scrollTo(0, scroll);
  };

  const onLoad = () => {
    const d = ref.current?.contentDocument;
    if (!d) return;
    d.fonts.ready
      .then(() => {
        apply();
        setReady(true);
        continueRender(handle);
      })
      .catch((e: unknown) => cancelRender(e));
  };

  useLayoutEffect(() => {
    if (ready) apply();
  });

  return <IFrame ref={ref} srcDoc={srcDoc} onLoad={onLoad} width={snap.width} height={snap.height} style={{ border: 0, display: "block", width: snap.width, height: snap.height, background: "#fff", ...style }} />;
}

/** Sets an input's or textarea's shown value: for typing, frame by frame. */
export const typed = (selector: string, text: string): Edit => (d) => {
  const el = d.querySelector(selector) as HTMLInputElement | HTMLTextAreaElement | null;
  if (el) el.value = text;
};

/** The browser window around a desktop screen: our own plain frame, with the address. */
export function Browser({ url, children, width }: { url: string; children: React.ReactNode; width: number }) {
  return (
    <div style={{ width, borderRadius: 14, overflow: "hidden", background: "#fff", boxShadow: "0 30px 80px rgba(20,17,15,0.16), 0 0 0 1px rgba(20,17,15,0.1)" }}>
      <div style={{ height: 44, display: "flex", alignItems: "center", gap: 18, padding: "0 18px", background: "#f1f1ef", borderBottom: "1px solid rgba(20,17,15,0.1)" }}>
        <div style={{ display: "flex", gap: 8 }}>
          {[0, 1, 2].map((i) => (
            <span key={i} style={{ width: 12, height: 12, borderRadius: 6, background: "rgba(20,17,15,0.16)" }} />
          ))}
        </div>
        <div style={{ flex: 1, height: 28, borderRadius: 8, background: "#fff", display: "flex", alignItems: "center", padding: "0 14px", fontFamily: MONO, fontSize: 15, color: "#5e564c" }}>{url}</div>
      </div>
      {children}
    </div>
  );
}

/** A phone: our own plain body around the screen. */
export function Phone({ children, scale = 1 }: { children: React.ReactNode; scale?: number }) {
  return (
    <div style={{ padding: 14 * scale, borderRadius: 54 * scale, background: "#14110f", boxShadow: "0 30px 80px rgba(20,17,15,0.22)", fontFamily: SANS }}>
      <div style={{ borderRadius: 42 * scale, overflow: "hidden", background: "#fff" }}>{children}</div>
    </div>
  );
}
