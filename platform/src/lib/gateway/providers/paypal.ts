import 'server-only';
import { orderedName } from '../../items';
import { prisma } from '../../db';
import { fromCents, toCents } from '../../money';
import type { InitiateInput, InitiateResult, MethodConfig } from '../types';
import { asObject } from './stripe';

/**
 * PayPal Orders v2, on the merchant own REST app.
 *
 * PayPal does not reliably webhook a capture back to us, so the return trip
 * through /api/webhooks/paypal captures explicitly and then marks the order.
 * That is why the approval link is created with intent CAPTURE rather than
 * AUTHORIZE — there is no second human step to wait for.
 */

function apiBase(config: MethodConfig): string {
  return config.sandbox
    ? 'https://api-m.sandbox.paypal.com'
    : 'https://api-m.paypal.com';
}

async function accessToken(config: MethodConfig): Promise<string | null> {
  const clientId = String(config.clientId ?? '');
  const secret = String(config.clientSecret ?? '');
  if (!clientId || !secret) return null;

  const res = await fetch(`${apiBase(config)}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${clientId}:${secret}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
    cache: 'no-store',
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { access_token?: string };
  return json.access_token ?? null;
}

export async function initiatePaypal(input: InitiateInput): Promise<InitiateResult> {
  const token = await accessToken(input.config);
  if (!token) {
    return { kind: 'error', message: 'PayPal is not configured for this store.' };
  }

  const res = await fetch(`${apiBase(input.config)}/v2/checkout/orders`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      // Same order, same PayPal order: a buyer who double-taps pays once.
      'PayPal-Request-Id': `mp_${input.order.id}`,
    },
    body: JSON.stringify({
      intent: 'CAPTURE',
      purchase_units: [
        {
          reference_id: input.order.ref,
          custom_id: input.order.id,
          description: orderedName(input.order, input.product.name).slice(0, 127),
          amount: {
            currency_code: input.order.currency,
            value: fromCents(input.order.amountCents, input.order.currency),
          },
        },
      ],
      application_context: {
        brand_name: input.ctx.notifications.storeName || input.ctx.account.name,
        user_action: 'PAY_NOW',
        shipping_preference: 'NO_SHIPPING',
        return_url: `${input.origin}/api/webhooks/paypal?order=${input.order.nonce}${input.home === input.origin ? '' : '&own=1'}`,
        cancel_url: `${input.home}/o/${input.order.nonce}/cancelled`,
      },
    }),
    cache: 'no-store',
  });

  if (!res.ok) {
    return { kind: 'error', message: 'PayPal refused the payment setup. Please try another method.' };
  }

  const json = (await res.json()) as {
    id?: string;
    links?: { rel: string; href: string }[];
  };
  const approve = json.links?.find((l) => l.rel === 'approve')?.href;
  if (!json.id || !approve) {
    return { kind: 'error', message: 'PayPal did not return an approval link.' };
  }

  await prisma.order.update({
    where: { id: input.order.id },
    data: { meta: { ...asObject(input.order.meta), paypal: { orderId: json.id } } },
  });

  return { kind: 'redirect', url: approve };
}

/**
 * Capture an approved PayPal order, then read it back and check that the money
 * is for this order: our id on it, the full amount, the right currency, and
 * settled. "Captured" alone says that somebody paid for something.
 */
export async function capturePaypal(
  config: MethodConfig,
  paypalOrderId: string,
  order: { id: string; amountCents: number; currency: string },
): Promise<{ ok: boolean; /** Money moved, but a person should look. */ review?: boolean; captureId?: string; error?: string }> {
  const token = await accessToken(config);
  if (!token) return { ok: false, error: 'PayPal credentials missing.' };

  const res = await fetch(`${apiBase(config)}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}/capture`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'PayPal-Request-Id': `mp_capture_${paypalOrderId}`,
    },
    cache: 'no-store',
  });

  const json = (await res.json().catch(() => ({}))) as { message?: string };
  // ORDER_ALREADY_CAPTURED means we lost the race with our own retry; the
  // money is there, and the check below says whose it is.
  if (!res.ok && !JSON.stringify(json).includes('ORDER_ALREADY_CAPTURED')) {
    return { ok: false, error: json.message ?? `PayPal capture failed (${res.status}).` };
  }

  const read = await fetch(`${apiBase(config)}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  }).catch(() => null);
  if (!read?.ok) return { ok: false, review: true, error: 'PayPal took the payment but could not be asked about it. Check it in PayPal.' };
  const units = ((await read.json().catch(() => ({}))) as PaypalOrder).purchase_units ?? [];
  return judgePaypal(units, order);
}

type PaypalOrder = {
  purchase_units?: {
    custom_id?: string;
    payments?: { captures?: { id: string; status: string; custom_id?: string; amount?: { value?: string; currency_code?: string } }[] };
  }[];
};

/** Whether what PayPal holds pays for this order. */
export function judgePaypal(
  units: NonNullable<PaypalOrder['purchase_units']>,
  order: { id: string; amountCents: number; currency: string },
): { ok: boolean; review?: boolean; captureId?: string; error?: string } {
  const unit = units[0];
  const capture = unit?.payments?.captures?.[0];
  if (units.length !== 1 || !capture) return { ok: false, error: 'PayPal did not complete the capture.' };
  if ((capture.custom_id ?? unit.custom_id) !== order.id) return { ok: false, error: 'That PayPal payment belongs to another order.' };
  const paid = { captureId: capture.id };
  if (capture.status === 'PENDING') return { ...paid, ok: false, review: true, error: 'PayPal is holding this payment. Check it in PayPal before delivering.' };
  if (capture.status !== 'COMPLETED') return { ...paid, ok: false, error: `PayPal says this payment is ${capture.status.toLowerCase().replace(/_/g, ' ')}.` };
  const currency = capture.amount?.currency_code ?? '';
  if (currency !== order.currency || toCents(capture.amount?.value ?? '0', currency) < order.amountCents) {
    return { ...paid, ok: false, review: true, error: `PayPal received ${capture.amount?.value ?? '?'} ${currency}, which is not the order total.` };
  }
  return { ...paid, ok: true };
}
