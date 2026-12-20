/** Names the one open quote that an exact amount at an address belongs to. */
export const slotOf = (network: string, address: string, coin: string, units: bigint | string) =>
  `${network}:${address.startsWith('0x') ? address.toLowerCase() : address}:${coin}:${units}`;

/** A payment sent in the last second of a quote still gets its rate. */
export const GRACE_MS = 10 * 60_000;

/** Transaction IDs are stored bare; Ethereum-type networks show them with 0x. */
export const shownTxid = (network: string, txid: string) => (['eth', 'bsc', 'polygon'].includes(network) ? `0x${txid}` : txid);
