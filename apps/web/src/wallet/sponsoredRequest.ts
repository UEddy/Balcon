/**
 * The sponsored transaction as the Concordium browser wallet needs it.
 *
 * web-sdk 12 keeps a contract transaction's energy in the header
 * (executionEnergyAmount), so Transaction.toJSON leaves
 * maxContractExecutionEnergy out of the payload. The wallet's popup shows an
 * init contract request by reading payload.maxContractExecutionEnergy.value
 * without a check (DisplayInitContract in concordium-browser-wallet), so the
 * popup crashed and stayed black. The update display checks for it first.
 *
 * The field is shown only: the payload's serialization does not include it,
 * so the bytes the sponsor signed, and the owner signs, stay the same.
 */
import { AccountTransactionType, Energy, type Transaction } from "@concordium/web-sdk";

type ContractPayload = { type: AccountTransactionType; maxContractExecutionEnergy?: Energy.Type };

export function forWallet(tx: Transaction.Signable): Transaction.Signable {
  const payload = tx.payload as unknown as ContractPayload | undefined;
  if (!payload || !tx.header) return tx;
  if (payload.type !== AccountTransactionType.InitContract && payload.type !== AccountTransactionType.Update) return tx;
  if (payload.maxContractExecutionEnergy !== undefined) return tx;
  return { ...tx, payload: { ...payload, maxContractExecutionEnergy: tx.header.executionEnergyAmount } } as unknown as Transaction.Signable;
}
