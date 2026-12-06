/**
 * The Agent Card is anchored on-chain by the SHA-256 of the exact bytes served at
 * /.well-known/agent-card.json. Any edit must update apps/web/agent-card.sha256 and,
 * once registered, the on-chain metadata_hash via setAgentURI.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const root = new URL("../", import.meta.url);
const bytes = readFileSync(new URL("public/.well-known/agent-card.json", root));
const recorded = readFileSync(new URL("agent-card.sha256", root), "utf8").trim();
const card = JSON.parse(bytes.toString("utf8"));

describe("agent card", () => {
  it("hashes to the recorded SHA-256, byte for byte", () => {
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(recorded);
  });

  it("is served unchanged by the build", () => {
    const built = new URL("dist/.well-known/agent-card.json", root);
    if (existsSync(built)) expect(createHash("sha256").update(readFileSync(built)).digest("hex")).toBe(recorded);
  });

  it("carries the fields the Concordium Agent Card spec names", () => {
    expect(card.type).toBe("https://eips.ethereum.org/EIPS/eip-8004#registration-v1");
    expect(card.name.length).toBeLessThanOrEqual(128);
    expect(card.description.length).toBeLessThanOrEqual(2048);
    for (const k of ["image", "version", "services", "x402Support", "active", "registrations", "capabilities", "skills", "defaultInputModes", "defaultOutputModes"]) expect(card).toHaveProperty(k);
    expect(card.x402Support).toBe(true);
    for (const s of card.skills) expect(Object.keys(s).sort()).toEqual(["description", "id", "name", "tags"]);
  });

  it("states the testnet executor, module, notes key and hard limits", () => {
    expect(card.balcon.network).toBe("ccd:4221332d34e1694168c2a0c0b3fd0f27");
    expect(card.balcon.moduleReference).toMatch(/^[0-9a-f]{64}$/);
    expect(card.balcon.notesPublicKey.publicKeyHex).toMatch(/^04[0-9a-f]{128}$/);
    expect(card.balcon.hardLimits.length).toBeGreaterThanOrEqual(4);
  });

  it("uses LF line endings and ends with one newline, so every tool hashes the same bytes", () => {
    const text = bytes.toString("utf8");
    expect(text).not.toContain("\r");
    expect(text.endsWith("}\n")).toBe(true);
  });
});
