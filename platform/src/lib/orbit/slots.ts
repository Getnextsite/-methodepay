/** Names the one open quote that an exact amount at an address belongs to. */
export const slotOf = (address: string, coin: string, units: bigint) => `tron:${address}:${coin}:${units}`;

/** A payment sent in the last second of a quote still gets its rate. */
export const GRACE_MS = 10 * 60_000;
