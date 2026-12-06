import { describe, expect, it } from "vitest";
import { parseRegistryPayload } from "../src/agent/registry";

const good = {
  network: "testnet",
  contract_address: { index: 12802, subindex: 0 },
  receive_name: "CIS-8004.register",
  parameter_json: { agent_uri: { None: [] } },
  parameter_hex: "00AB",
  suggested_energy: 30000,
};
const p = (o: unknown) => () => parseRegistryPayload(JSON.stringify(o));

describe("agent registry payload", () => {
  it("accepts the service's register, setAgentURI and setAgentWallet output for the testnet registry", () => {
    expect(parseRegistryPayload(JSON.stringify(good))).toEqual({ receiveName: "CIS-8004.register", parameterHex: "00ab", energy: 30000n, parameterJson: { agent_uri: { None: [] } } });
    for (const r of ["CIS-8004.setAgentURI", "CIS-8004.setAgentWallet"]) expect(parseRegistryPayload(JSON.stringify({ ...good, receive_name: r })).receiveName).toBe(r);
  });

  it("refuses anything else", () => {
    expect(() => parseRegistryPayload("not json")).toThrow("registry-not-json");
    expect(p({ ...good, network: "mainnet" })).toThrow("registry-not-testnet");
    expect(p({ ...good, contract_address: { index: 1, subindex: 0 } })).toThrow("registry-wrong-contract");
    expect(p({ ...good, receive_name: "CIS-8004.transfer" })).toThrow("registry-wrong-entrypoint");
    expect(p({ ...good, receive_name: "balcon_estate.withdraw" })).toThrow("registry-wrong-entrypoint");
    expect(p({ ...good, parameter_hex: "0" })).toThrow("registry-bad-parameter");
    expect(p({ ...good, suggested_energy: 10_000_000 })).toThrow("registry-bad-energy");
  });
});
