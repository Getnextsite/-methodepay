import { ed25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha256';
import { base58 } from '@scure/base';

/**
 * The little of Solana's key handling this app needs, on the same audited
 * curve library ethers uses, instead of the whole Solana SDK.
 */

/** A Solana address as its 32 bytes, or an error for anything else. */
export function solanaKey(address: string): Uint8Array {
  const bytes = base58.decode(address);
  if (bytes.length !== 32) throw new Error(`Not a Solana address: ${address}`);
  return bytes;
}

function onCurve(bytes: Uint8Array): boolean {
  try {
    ed25519.ExtendedPoint.fromHex(bytes);
    return true;
  } catch {
    return false;
  }
}

const MARKER = new TextEncoder().encode('ProgramDerivedAddress');

/** Solana's findProgramAddress: the first bump from 255 down that lands off the curve. */
export function programAddress(seeds: Uint8Array[], program: string): string {
  const programBytes = solanaKey(program);
  for (let bump = 255; bump >= 0; bump -= 1) {
    const parts = [...seeds, Uint8Array.of(bump), programBytes, MARKER];
    const joined = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) {
      joined.set(p, at);
      at += p.length;
    }
    const hash = sha256(joined);
    if (!onCurve(hash)) return base58.encode(hash);
  }
  throw new Error('No program address found.');
}

/** A fresh, random Solana address (tests only need the public half). */
export function randomSolanaAddress(): string {
  return base58.encode(ed25519.getPublicKey(ed25519.utils.randomPrivateKey()));
}
