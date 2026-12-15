/**
 * Give every existing order a Payment ID. Safe to run more than once: it only
 * touches orders that have none. Run with: npm run backfill:payment-ids
 */
import { PrismaClient } from '@prisma/client';
import { newPaymentId } from '../src/lib/confirmation/profile';

const prisma = new PrismaClient();

async function main() {
  let done = 0;
  for (;;) {
    const batch = await prisma.order.findMany({ where: { paymentId: null }, select: { id: true }, take: 200 });
    if (!batch.length) break;
    for (const { id } of batch) {
      for (let attempt = 0; attempt < 6; attempt++) {
        try {
          await prisma.order.updateMany({ where: { id, paymentId: null }, data: { paymentId: newPaymentId() } });
          break;
        } catch {
          // Unique clash: draw again.
        }
      }
      done++;
    }
  }
  console.log(`Payment IDs added to ${done} orders.`);
}

main().finally(() => prisma.$disconnect());
