import { describe, expect, it } from "vitest";
import { AccountAddress, SequenceNumber, type ChainParameters, type ConcordiumGRPCClient } from "@concordium/web-sdk";
import { NodeChain } from "../src/node.js";

const exec = AccountAddress.fromBuffer(new Uint8Array(32).fill(4).buffer);
const E = { index: 13347n, subindex: 0n };
const params = { euroPerEnergy: { numerator: 1n, denominator: 1n }, microGTUPerEuro: { numerator: 1n, denominator: 1n } } as unknown as ChainParameters;
const signer = { getSignatureCount: () => 1n, sign: async () => ({ 0: { 0: "00".repeat(64) } }) };

function chain(simulation: "success" | "failure") {
  const sent: string[] = [];
  const invoked: { method: string; invoker: string }[] = [];
  const grpc = {
    invokeContract: async (ctx: { method: { value: string }; invoker: AccountAddress.Type }) => {
      invoked.push({ method: String(ctx.method.value), invoker: AccountAddress.toBase58(ctx.invoker) });
      return simulation === "success" ? { tag: "success", usedEnergy: 600n, events: [] } : { tag: "failure", usedEnergy: 600n, reason: { tag: "rejectedReceive", rejectReason: -6 } };
    },
    getNextAccountNonce: async () => ({ nonce: SequenceNumber.create(3n) }),
    getBlockChainParameters: async () => params,
    sendTransaction: async () => (sent.push("tx"), { buffer: new Uint8Array(32).fill(0xab) }),
    getBlockItemStatus: async () => ({ status: "finalized", outcome: { blockHash: {}, summary: { type: "accountTransaction", cost: 123n, sender: exec, transactionType: "update", transactionHash: "ab".repeat(32), outcome: "success" } } }),
  } as unknown as ConcordiumGRPCClient;
  return { node: new NodeChain(grpc, { address: exec, signer: signer as never }), sent, invoked };
}

describe("the agent's own timer calls are simulated first", () => {
  it("sends nothing and pays nothing when the contract would refuse the ping (a just-settled contract)", async () => {
    const c = chain("failure");
    await expect(c.node.executorPing(E)).rejects.toThrow(/would be refused/);
    expect(c.sent).toHaveLength(0);
    expect(c.invoked).toEqual([{ method: "balcon_estate.executorPing", invoker: AccountAddress.toBase58(exec) }]);
  });

  it("does the same for takeOver", async () => {
    const c = chain("failure");
    await expect(c.node.takeOver(E)).rejects.toThrow(/would be refused/);
    expect(c.sent).toHaveLength(0);
  });

  it("sends the ping when the simulation succeeds", async () => {
    const c = chain("success");
    await c.node.executorPing(E).catch(() => undefined);
    expect(c.invoked).toHaveLength(1);
    expect(c.sent).toHaveLength(1);
  });
});
