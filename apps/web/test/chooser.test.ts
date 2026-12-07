import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { COPY } from "../src/copy";
import { GetStarted } from "../src/ui/GetStarted";

describe("Get started chooser", () => {
  const html = renderToStaticMarkup(createElement(GetStarted));

  it("uses the agreed wording", () => {
    expect(COPY.chooser.open).toBe("Get started");
    expect(COPY.chooser.owner).toEqual({ tag: "For owners", title: "Protect my valuables", body: "Choose who receives what, and check in." });
    expect(COPY.chooser.heir).toEqual({ tag: "For heirs", title: "Something was left to me", body: "Prove it's you and receive it." });
  });

  it("is one button that opens a dialog named by its title", () => {
    expect(html).toMatch(/<button[^>]*aria-haspopup="dialog"[^>]*>Get started<\/button>/);
    const labelledBy = /<dialog[^>]*aria-labelledby="([^"]+)"/.exec(html)?.[1];
    expect(labelledBy).toBeTruthy();
    expect(html).toContain(`<h2 id="${labelledBy}">${COPY.chooser.title}</h2>`);
    expect(html).toMatch(/aria-label="Close"/);
  });

  it("offers the two paths, owner first", () => {
    const links = [...html.matchAll(/<a class="choice" href="([^"]+)"/g)].map((m) => m[1]);
    expect(links).toEqual(["/app", "/heir"]);
    expect(html.indexOf(COPY.chooser.owner.title)).toBeLessThan(html.indexOf(COPY.chooser.heir.title));
  });

  it("header keeps only For judges and Get started", () => {
    const shell = readFileSync(new URL("../src/ui/Shell.tsx", import.meta.url), "utf8");
    const nav = /<nav[\s\S]*?<\/nav>/.exec(shell)?.[0] ?? "";
    expect([...nav.matchAll(/href="([^"]+)"/g)].map((m) => m[1])).toEqual(["/judges"]);
    expect(nav).toContain("<GetStarted");
  });

  it("illustrations use only the theme colours", () => {
    const src = readFileSync(new URL("../src/ui/Illustrations.tsx", import.meta.url), "utf8");
    expect(src).not.toMatch(/#[0-9a-f]{3,6}\b|rgb|fill="|stroke="/i);
  });
});
