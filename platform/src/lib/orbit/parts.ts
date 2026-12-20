import 'server-only';
import type { CryptoPaymentSession, CryptoTransfer, Prisma } from '@prisma/client';
import { prisma } from '../db';

/**
 * An order paid in parts: every part that arrived so far, in order. The first
 * part's session holds the amount the buyer was asked for.
 */
export type Parts = {
  sessions: (CryptoPaymentSession & { transfer: CryptoTransfer })[];
  target: bigint;
  received: bigint;
};

const big = (d: Prisma.Decimal) => BigInt(d.toFixed(0));

export async function partsOf(orderId: string): Promise<Parts | null> {
  const found = await prisma.cryptoPaymentSession.findMany({ where: { orderId, status: 'PARTIAL' }, include: { transfer: true }, orderBy: { createdAt: 'asc' } });
  const sessions = found.filter((s): s is Parts['sessions'][number] => s.transfer !== null);
  if (!sessions.length) return null;
  return { sessions, target: big(sessions[0].units), received: sessions.reduce((sum, s) => sum + big(s.transfer.units), 0n) };
}
