/**
 * Sending a sign-ready payload from Concordium's Agent Registry service (its build_register,
 * build_set_agent_uri and build_set_agent_wallet tools) from the owner's browser wallet.
 * Concordium offers no registry web app; the service holds no keys and returns the
 * parameter bytes for the owner's wallet to submit. Only the testnet CIS-8004 registry
 * and these three entrypoints are accepted.
 */
import { ContractName, EntrypointName, Parameter, serializeUpdateContractParameters } from "@concordium/web-sdk";
import { toHex } from "../notes/seal";

/** Concordium's testnet CIS-8004 Agent Registry, as its Agent Registry service's contract_info reports. */
export const TESTNET_REGISTRY = { index: 12802n, subindex: 0n };
/** The registry's module on testnet, from the same contract_info answer. */
export const TESTNET_REGISTRY_MODULE = "0e57473715d1c2a364fa626b8783688db32b7fac9d0e2fc97043da91e1a7d3eb";
export const REGISTRY_ENTRYPOINTS = ["CIS-8004.register", "CIS-8004.setAgentURI", "CIS-8004.setAgentWallet"] as const;
export type RegistryEntrypoint = (typeof REGISTRY_ENTRYPOINTS)[number];
const MAX_ENERGY = 100_000n;

export interface RegistryPayload {
  receiveName: RegistryEntrypoint;
  parameterHex: string;
  energy: bigint;
  parameterJson: unknown;
}

/** Parses the service's JSON output as pasted. Throws a plain reason when anything is off. */
export function parseRegistryPayload(text: string): RegistryPayload {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    throw new Error("registry-not-json");
  }
  const o = v as { network?: unknown; contract_address?: { index?: unknown; subindex?: unknown }; receive_name?: unknown; parameter_hex?: unknown; hex?: unknown; suggested_energy?: unknown; parameter_json?: unknown };
  if (o.network !== "testnet") throw new Error("registry-not-testnet");
  if (BigInt(Number(o.contract_address?.index ?? -1)) !== TESTNET_REGISTRY.index || BigInt(Number(o.contract_address?.subindex ?? -1)) !== TESTNET_REGISTRY.subindex) {
    throw new Error("registry-wrong-contract");
  }
  if (!REGISTRY_ENTRYPOINTS.includes(o.receive_name as RegistryEntrypoint)) throw new Error("registry-wrong-entrypoint");
  const hex = o.parameter_hex ?? o.hex;
  if (typeof hex !== "string" || !/^([0-9a-f]{2}){1,65535}$/i.test(hex)) throw new Error("registry-bad-parameter");
  const energy = typeof o.suggested_energy === "number" && Number.isInteger(o.suggested_energy) ? BigInt(o.suggested_energy) : 30_000n;
  if (energy < 1n || energy > MAX_ENERGY) throw new Error("registry-bad-energy");
  return { receiveName: o.receive_name as RegistryEntrypoint, parameterHex: hex.toLowerCase(), energy, parameterJson: o.parameter_json ?? null };
}

/**
 * Checks that the schema JSON the wallet will serialise gives exactly the bytes the
 * service built, so the wallet sends what was reviewed.
 */
export function sameParameter(p: RegistryPayload, moduleSchemaBase64: string): boolean {
  const [contract, entrypoint] = p.receiveName.split(".") as [string, string];
  const schema = Uint8Array.from(atob(moduleSchemaBase64), (c) => c.charCodeAt(0));
  const bytes = serializeUpdateContractParameters(ContractName.fromString(contract), EntrypointName.fromString(entrypoint), p.parameterJson, schema.buffer);
  return toHex(new Uint8Array(Parameter.toBuffer(bytes))) === p.parameterHex;
}
