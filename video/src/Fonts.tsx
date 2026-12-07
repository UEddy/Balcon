import { useState } from "react";
import { cancelRender, continueRender, delayRender, staticFile } from "remotion";

const FACES: [family: string, file: string, descriptors?: FontFaceDescriptors][] = [
  ["Instrument Serif", "InstrumentSerif-Regular.woff2"],
  ["Geist", "Geist-Variable.woff2", { weight: "100 900" }],
  ["Geist Mono", "GeistMono-Variable.woff2", { weight: "100 900" }],
];

let loaded: Promise<unknown> | null = null;

/** Loads the site's own fonts (copied from apps/web/public/fonts) before the first frame renders. */
export function useFonts() {
  const [handle] = useState(() => delayRender("Loading fonts"));
  if (!loaded) {
    loaded = Promise.all(
      FACES.map(([family, file, d]) =>
        new FontFace(family, `url(${staticFile(`fonts/${file}`)}) format("woff2")`, d).load().then((f) => document.fonts.add(f)),
      ),
    );
  }
  loaded.then(() => continueRender(handle)).catch((e: unknown) => cancelRender(e));
}
