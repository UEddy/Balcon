/**
 * The heir's access token for one valuable's handover plan, kept in this
 * browser only. It is issued when the claim is confirmed and opens the plan
 * once the valuable is handed over.
 */
import type { EstateRef } from "../estate/flows";

export interface TokenStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const key = (estate: EstateRef, itemId: number) => `balcon:handover:${estate.index}:${estate.subindex}:${itemId}`;

export function saveHandoverToken(s: TokenStorage, estate: EstateRef, itemId: number, token: string): void {
  if (/^[0-9a-f]{64}$/.test(token)) s.setItem(key(estate, itemId), token);
}

export function handoverToken(s: TokenStorage, estate: EstateRef, itemId: number): string | undefined {
  const t = s.getItem(key(estate, itemId));
  return t && /^[0-9a-f]{64}$/.test(t) ? t : undefined;
}
