import { NextResponse } from 'next/server';
import { pruneAttempts } from '@/lib/throttle';
import { safeEqual } from '@/lib/crypto';
import { runRecoveryForAll } from '@/lib/recovery';
import { sweepChainChecks } from '@/lib/chain/reconcile';
import { retryDueWebhooks } from '@/lib/webhooks';
import { runMonitorForAll } from '@/lib/monitor';
import { pruneNotificationLog, retryDueNotifications } from '@/lib/notifications/outbox';
import { pruneUnsentReceipts } from '@/lib/confirmation/service';
import { pruneCheckoutCodes } from '@/lib/checkout-code';
import { checkAllDomains } from '@/lib/domains/service';
import { sweepStorePlans } from '@/lib/plan-store';
import { checkOrbit } from '@/lib/orbit/health';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/**
 * Housekeeping: abandoned checkout reminders, a re-check of every crypto
 * payment still waiting for confirmations, webhook retries that are due, a
 * health check of every merchant's payment providers, email/Telegram
 * notifications waiting for a retry, receipts attached but never sent, old
 * checkout codes, and plans that are ending. All are idempotent, so a scheduler may call this as often as it likes (an external one can run
 * it every few minutes; Vercel's free plan runs it once a day).
 */
async function handle(request: Request) {
  const secret = process.env.CRON_SECRET ?? '';
  if (!secret) {
    return NextResponse.json({ error: 'CRON_SECRET is not set, so this endpoint is disabled.' }, { status: 503 });
  }
  const header = request.headers.get('authorization') ?? '';
  const presented = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
  if (!presented || !safeEqual(presented, secret)) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  }

  await checkOrbit().catch(() => null);
  const [recovery, chain, webhooks, monitor, notifications, notificationLog, receipts, codes, attempts, domains, plans] = await Promise.all([
    runRecoveryForAll().catch((e) => ({ error: String(e) })),
    sweepChainChecks().catch((e) => ({ error: String(e) })),
    retryDueWebhooks({ limit: 200 }).catch((e) => ({ error: String(e) })),
    runMonitorForAll().catch((e) => ({ error: String(e) })),
    retryDueNotifications({ limit: 300 }).catch((e) => ({ error: String(e) })),
    pruneNotificationLog().catch((e) => ({ error: String(e) })),
    pruneUnsentReceipts().catch((e) => ({ error: String(e) })),
    pruneCheckoutCodes().catch((e) => ({ error: String(e) })),
    pruneAttempts().catch((e) => ({ error: String(e) })),
    checkAllDomains().catch((e) => ({ error: String(e) })),
    sweepStorePlans().catch((e) => ({ error: String(e) })),
  ]);
  return NextResponse.json({ recovery, chain, webhooks, monitor, notifications, notificationLog, receipts, codes, attempts, domains, plans });
}

export const GET = handle;
export const POST = handle;
