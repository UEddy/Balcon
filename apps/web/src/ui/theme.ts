/**
 * Light and dark themes. The page follows the system setting until the person
 * picks one with the header button; that choice is kept in localStorage and
 * applied by a small script in index.html before the first paint.
 */
export type Theme = "light" | "dark";

const KEY = "balcon-theme";
const BG: Record<Theme, string> = { light: "#f4efe6", dark: "#12100e" };

export function currentTheme(): Theme {
  const set = document.documentElement.dataset.theme;
  if (set === "light" || set === "dark") return set;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // Private mode: the choice lasts for this page only.
  }
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", BG[theme]));
}
