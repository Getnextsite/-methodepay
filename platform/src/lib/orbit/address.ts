import { createHash } from 'node:crypto';
import { getAddress } from 'ethers';
import { addressProblem, networkInfo } from '../crypto-catalog';

/**
 * Stricter than the shape check in crypto-catalog: most address formats carry
 * a checksum, so one mistyped or missing character can be caught before any
 * money is sent to nobody.
 */

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

export function base58Decode(text: string): Buffer | null {
  let n = 0n;
  for (const ch of text) {
    const i = B58.indexOf(ch);
    if (i < 0) return null;
    n = n * 58n + BigInt(i);
  }
  const hex = n === 0n ? '' : n.toString(16);
  const zeros = text.match(/^1*/)![0].length;
  return Buffer.concat([Buffer.alloc(zeros), Buffer.from(hex.length % 2 ? `0${hex}` : hex, 'hex')]);
}

function base58CheckOk(address: string): boolean {
  const raw = base58Decode(address);
  if (!raw || raw.length !== 25) return false;
  const sha = (b: Buffer) => createHash('sha256').update(b).digest();
  return sha(sha(raw.subarray(0, 21))).subarray(0, 4).equals(raw.subarray(21));
}

/** BIP-173 (witness version 0) and BIP-350 (version 1 and up). */
function bech32Ok(address: string): boolean {
  if (address !== address.toLowerCase() && address !== address.toUpperCase()) return false;
  const a = address.toLowerCase();
  const sep = a.lastIndexOf('1');
  const hrp = a.slice(0, sep);
  const data = [...a.slice(sep + 1)].map((c) => 'qpzry9x8gf2tvdw0s3jn54khce6mua7l'.indexOf(c));
  if (data.length < 7 || data.includes(-1)) return false;
  const expanded = [...[...hrp].map((c) => c.charCodeAt(0) >> 5), 0, ...[...hrp].map((c) => c.charCodeAt(0) & 31), ...data];
  const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of expanded) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i += 1) if ((top >>> i) & 1) chk ^= GEN[i];
  }
  return chk >>> 0 === (data[0] === 0 ? 1 : 0x2bc830a3);
}

const TYPO = 'has a typing mistake: its built-in checksum does not match. Copy it again from your wallet.';

/** Null when the address is good for this coin and network, otherwise why not. */
export function strictAddressProblem(coin: string, network: string, address: string): string | null {
  const shape = addressProblem(coin, network, address);
  if (shape) return shape;
  const a = address.trim();
  const id = networkInfo(coin, network)?.id;
  const bad = `This ${coin} address ${TYPO}`;
  if (/^0x[0-9a-fA-F]{40}$/.test(a)) {
    const mixed = /[a-f]/.test(a) && /[A-F]/.test(a);
    if (!mixed) return null; // No checksum in an all-lower-case address.
    try {
      getAddress(a);
      return null;
    } catch {
      return bad;
    }
  }
  if (id === 'TRC20' || id === 'Dogecoin') return base58CheckOk(a) ? null : bad;
  if (id === 'Bitcoin' || id === 'Litecoin') {
    const ok = /^(bc1|ltc1)/i.test(a) ? bech32Ok(a) : base58CheckOk(a);
    return ok ? null : bad;
  }
  if (id === 'Solana') return base58Decode(a)?.length === 32 ? null : `This is not a complete Solana address. Copy it again from your wallet.`;
  return null;
}

/** One spelling per address, so the same one cannot be saved twice. */
export function canonicalAddress(address: string): string {
  const a = address.trim();
  if (/^0x[0-9a-fA-F]{40}$/.test(a)) return getAddress(a.toLowerCase());
  if (/^(bc1|ltc1)/i.test(a)) return a.toLowerCase();
  return a;
}

export function shortAddress(address: string): string {
  return address.length > 16 ? `${address.slice(0, 6)}…${address.slice(-6)}` : address;
}
