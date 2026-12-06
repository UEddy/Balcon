import { describe, expect, it } from "vitest";
import { scrub, wcLog } from "../src/wallet/wcLog";
import { walletPairingLink } from "../src/wallet/connectors";

describe("Concordium Wallet diagnostics", () => {
  it("never keeps a pairing link, key, topic or account in the log", () => {
    const link = `wc:${"ab".repeat(32)}@2?relay-protocol=irn&symKey=${"cd".repeat(32)}&expiryTimestamp=1`;
    const account = "4rEDDR5GGbEbZu5x4PcW6ZYrHtK7rCB5mXLqRpaQeVHWHwQhSU";
    const s = scrub(`failed ${link} for ${account} topic ${"ef".repeat(32)}`);
    expect(s).toBe("failed wc:[link] for [account] topic [hex]");
    wcLog.clear();
    for (let i = 0; i < 60; i++) wcLog.push(`line ${i}`);
    expect(wcLog.lines()).toHaveLength(50);
    expect(wcLog.lines().at(-1)).toMatch(/ line 59$/);
  });

  it("hands the Concordium Wallet the plain wc: link", () => {
    expect(walletPairingLink("wc:abc@2?x=1")).toBe("wc:abc@2?x=1");
    expect(() => walletPairingLink("cryptox-wc://wc?uri=x")).toThrow();
  });
});
