import type { EstateRef } from "../estate/flows";

/** Query parameter names of a claim link, as people see them: /heir?v=7001&i=0. */
export const CLAIM_LINK_PARAMS = { estate: "v", item: "i", decline: "d" } as const;

/** Parses a claim link. Item ids are the contract's, counted from 0. */
export function readClaimLink(search: string): { estate?: EstateRef; itemId?: number; decline?: true } {
  const q = new URLSearchParams(search);
  const index = q.get(CLAIM_LINK_PARAMS.estate);
  const item = q.get(CLAIM_LINK_PARAMS.item);
  return {
    ...(index && /^\d+$/.test(index) ? { estate: { index, subindex: "0" } } : {}),
    ...(item && /^\d+$/.test(item) ? { itemId: Number(item) } : {}),
    ...(q.get(CLAIM_LINK_PARAMS.decline) === "1" ? { decline: true as const } : {}),
  };
}

/** Builds the path of a claim link for one valuable. */
export function claimLinkPath(estate: EstateRef, itemId: number): string {
  const q = new URLSearchParams({ [CLAIM_LINK_PARAMS.estate]: estate.index, [CLAIM_LINK_PARAMS.item]: String(itemId) });
  return `/heir?${q.toString()}`;
}
