/**
 * Testnet explorer links. Base from Concordium's Agent Registry service
 * (explorer_base for testnet); query parameters as the explorer's own
 * front end builds them (dcount, dentity and dhash, dmoduleReference,
 * dcontractAddressIndex and dcontractAddressSubIndex, daddress).
 */
export const EXPLORER = "https://testnet.ccdscan.io";

export const explorerTx = (hash: string) => `${EXPLORER}/?dcount=1&dentity=transaction&dhash=${encodeURIComponent(hash)}`;
export const explorerModule = (ref: string) => `${EXPLORER}/?dcount=1&dentity=module&dmoduleReference=${encodeURIComponent(ref)}`;
export const explorerContract = (index: string, subindex = "0") =>
  `${EXPLORER}/?dcount=1&dentity=contract&dcontractAddressIndex=${encodeURIComponent(index)}&dcontractAddressSubIndex=${encodeURIComponent(subindex)}`;
export const explorerAccount = (address: string) => `${EXPLORER}/?dcount=1&dentity=account&daddress=${encodeURIComponent(address)}`;
