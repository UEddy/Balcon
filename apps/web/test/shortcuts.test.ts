import { describe, expect, it } from "vitest";
import { shortcutFor } from "../src/owner/shortcuts";

const key = (k: string, over: { target?: unknown; ctrlKey?: boolean } = {}) =>
  shortcutFor({ key: k, ctrlKey: over.ctrlKey ?? false, metaKey: false, altKey: false, target: (over.target ?? null) as EventTarget | null });
const field = (tag: string) => ({ closest: (sel: string) => (sel.split(",").some((s) => s.trim() === tag) ? {} : null) });

describe("dashboard shortcuts", () => {
  it("maps C, N and ? to their actions", () => {
    expect(key("c")).toBe("checkin");
    expect(key("C")).toBe("checkin");
    expect(key("n")).toBe("new");
    expect(key("?")).toBe("help");
    expect(key("x")).toBeUndefined();
  });

  it("stays out of the way while typing or with a modifier key", () => {
    for (const tag of ["input", "textarea", "select"]) expect(key("c", { target: field(tag) })).toBeUndefined();
    expect(key("c", { ctrlKey: true })).toBeUndefined();
  });
});
