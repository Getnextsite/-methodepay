import { NextResponse } from 'next/server';
import { safeEqual } from '@/lib/crypto';
import { webhookSecret } from '@/lib/notifications/telegram-buttons';
import { handleTelegramUpdate } from '@/lib/notifications/telegram-bot';

export const dynamic = 'force-dynamic';

/**
 * Telegram calls this when a merchant taps a button under a payment alert.
 * Telegram sends back the secret we gave it in setWebhook; without it, the
 * call is refused before anything is read.
 */
export async function POST(request: Request, props: { params: Promise<{ accountId: string }> }) {
  const params = await props.params;
  if (!/^[a-z0-9]{20,40}$/.test(params.accountId)) {
    return NextResponse.json({ error: 'Not found.' }, { status: 404 });
  }
  const presented = request.headers.get('x-telegram-bot-api-secret-token') ?? '';
  if (!presented || !safeEqual(presented, webhookSecret(params.accountId))) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  }
  const update = await request.json().catch(() => null);
  if (update && typeof update === 'object') {
    await handleTelegramUpdate(params.accountId, update).catch((error) => {
      console.error('[telegram webhook]', error);
    });
  }
  // Always 200 once authenticated, or Telegram re-sends the same tap.
  return NextResponse.json({ ok: true });
}
