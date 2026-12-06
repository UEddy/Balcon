/** The site's colour tokens (apps/web/src/styles.css), one set per theme. */
export const THEMES = {
  light: {
    ink: "#14110f",
    onInk: "#f4efe6",
    muted: "#5e564c",
    paper: "#f4efe6",
    paper2: "#ebe3d5",
    card: "#fbf8f2",
    brass: "#b08d57",
    brassDeep: "#7d6136",
    line: "rgba(20, 17, 15, 0.12)",
    lineStrong: "rgba(20, 17, 15, 0.28)",
    device: "#14110f",
  },
  dark: {
    ink: "#efe7da",
    onInk: "#12100e",
    muted: "#9b9184",
    paper: "#12100e",
    paper2: "#221e1a",
    card: "#1a1714",
    brass: "#c6a167",
    brassDeep: "#d9bb85",
    line: "rgba(239, 231, 218, 0.1)",
    lineStrong: "rgba(239, 231, 218, 0.24)",
    device: "#2a2521",
  },
} as const;

export type ThemeName = keyof typeof THEMES;
export type Theme = (typeof THEMES)[ThemeName];

export const SERIF = "'Instrument Serif', serif";
export const SANS = "'Geist', system-ui, sans-serif";
export const MONO = "'Geist Mono', ui-monospace, monospace";
