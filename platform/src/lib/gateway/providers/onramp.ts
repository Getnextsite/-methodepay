import 'server-only';
import { createHmac } from 'node:crypto';
import { prisma } from '../../db';
import { env } from '../../env';
import { fromCents } from '../../money';
import { readConfig } from '../config';
import type { InitiateInput, InitiateResult } from '../types';
import { onrampPayCurrency } from '../onramp-buttons';
import { ONRAMP_API_HOST, ONRAMP_CHECKOUT_HOST } from '../onramp-hosts';
import { isOnrampProviderLive, onrampMinimumUsd } from './provider-status';

/**
 * The on-ramp rails: OnRamPay, its one-button-per-provider rails, and Alchemy
 * Pay.
 *
 * They share one shape: we hand the buyer a URL with the amount, the
 * merchant payout address and our order reference, and the provider settles
 * crypto to the merchant wallet. None of them puts us in custody of funds,
 * which is the whole reason the plugin reached for them in the first place —
 * these are the rails that work where Stripe will not open an account.
 *
 * The honest limitation, carried over from the plugin: a hosted widget URL is
 * a redirect, not a contract. Settlement is confirmed either by the provider
 * callback (where one exists) or by the merchant confirming receipt. Orders on
 * these rails land in AWAITING_VERIFICATION, never straight to PAID.
 */

/** Hostname only: strips scheme, path and anything that is not a host char. */
function cleanHost(value: unknown, fallback: string): string {
  const host = String(value ?? '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/[/?#].*$/, '')
    .replace(/[^A-Za-z0-9.-]/g, '');
  return host || fallback;
}

async function onrampGet(url: string): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(30_000) });
    if (!res.ok) return null;
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Token OnRamPay echoes back on its callback. Derived from a server secret, so
 * unlike the order nonce the buyer never sees it and cannot forge "I paid".
 */
export function onrampCallbackToken(orderId: string): string {
  return createHmac('sha256', env.sessionSecret).update(`onramppay:${orderId}`).digest('hex');
}

/**
 * OnRamPay, ported from the plugin's three-step flow:
 *
 *   1. convert the order total to USD        (control/convert.php)
 *   2. register the payout wallet + callback (control/wallet.php -> address_in)
 *   3. redirect to {domain}/process-payment.php with that address_in
 *
 * Skipping 1 and 2 and sending the wallet straight to the checkout host is
 * what produces OnRamPay's "Invalid Request" page.
 */
export async function initiateOnRamPay(
  input: InitiateInput,
  lockedProvider?: string,
): Promise<InitiateResult> {
  // A promoted button (Skrill, Revolut, PayPal US…) may carry its own
  // wallet, or borrow the shared OnRamPay one.
  const shared = readConfig(
    input.ctx.methods.find((m) => m.key === 'onramppay') ?? null,
    'onramppay',
  );
  const wallet =
    String(input.config.wallet ?? '').trim() || String(shared.wallet ?? '').trim();

  if (!wallet) {
    return { kind: 'error', message: 'This payment method is not configured for this store.' };
  }

  const apiHost = cleanHost(input.config.apiDomain ?? shared.apiDomain, ONRAMP_API_HOST);
  const domain = cleanHost(input.config.domain ?? shared.domain, ONRAMP_CHECKOUT_HOST);

  // Which on-ramp: the locked one, else the first the merchant enabled.
  const enabled = String(input.config.providers ?? shared.providers ?? '')
    .split(',')
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
  const tag =
    (lockedProvider ?? String(input.config.onrampTag ?? '').trim()) || enabled[0] || 'stripe';

  // 1. OnRamPay only prices in USD.
  let amountUsd = Number(fromCents(input.order.amountCents, input.order.currency));
  if (input.order.currency.toUpperCase() !== 'USD') {
    const conv = await onrampGet(
      `https://${apiHost}/control/convert.php?value=${encodeURIComponent(
        fromCents(input.order.amountCents, input.order.currency),
      )}&from=${encodeURIComponent(input.order.currency.toLowerCase())}`,
    );
    const converted = Number(conv?.value_coin);
    if (!Number.isFinite(converted) || converted <= 0) {
      return {
        kind: 'error',
        message: 'Currency conversion failed. Please try another payment method.',
      };
    }
    amountUsd = converted;
  }
  amountUsd = Math.round(amountUsd * 100) / 100;

  // The upstream retires providers without warning — `upi` was a first-class
  // button here long after its id stopped existing, so every buyer who chose
  // it reached a dead end on the provider's own page.
  if (!(await isOnrampProviderLive(tag))) {
    return {
      kind: 'error',
      message: 'That payment option is not available right now. Please choose another.',
    };
  }

  const minimum = await onrampMinimumUsd(tag, async (value, currency) => {
    const conv = await onrampGet(
      `https://${apiHost}/control/convert.php?value=${encodeURIComponent(
        String(value),
      )}&from=${encodeURIComponent(currency.toLowerCase())}`,
    );
    const usd = Number(conv?.value_coin);
    return Number.isFinite(usd) && usd > 0 ? usd : null;
  });

  if (minimum !== null && amountUsd < minimum) {
    return {
      kind: 'error',
      message: `This payment method needs an order of at least $${minimum.toFixed(2)} USD.`,
    };
  }

  // Some providers take one local currency only. The settlement check still
  // compares USD, which is what the network reports back.
  const payCurrency = onrampPayCurrency(tag);
  let payAmount = amountUsd;
  if (payCurrency !== 'USD') {
    if (input.order.currency.toUpperCase() === payCurrency) {
      payAmount = Number(fromCents(input.order.amountCents, input.order.currency));
    } else {
      const conv = await onrampGet(
        `https://${apiHost}/control/convert.php?value=100&from=${payCurrency.toLowerCase()}`,
      );
      const usdPer100 = Number(conv?.value_coin);
      if (!Number.isFinite(usdPer100) || usdPer100 <= 0) {
        return {
          kind: 'error',
          message: 'Currency conversion failed. Please try another payment method.',
        };
      }
      payAmount = Math.ceil((amountUsd * 100 * 100) / usdPer100) / 100;
    }
  }

  // 2. Register the payout wallet. OnRamPay answers with a one-off tracking
  // address and will call us back on this URL when the buyer has paid.
  const callback =
    `${input.origin}/api/webhooks/provider/onramppay` +
    `?order=${encodeURIComponent(input.order.ref)}&token=${onrampCallbackToken(input.order.id)}`;
  const registered = await onrampGet(
    `https://${apiHost}/control/wallet.php?address=${encodeURIComponent(wallet)}` +
      `&callback=${encodeURIComponent(callback)}`,
  );
  const addressIn = String(registered?.address_in ?? '');
  if (!addressIn) {
    return {
      kind: 'error',
      message: 'Could not start this payment. The store needs to check its payout wallet address.',
    };
  }

  const previousMeta =
    input.order.meta && typeof input.order.meta === 'object' && !Array.isArray(input.order.meta)
      ? (input.order.meta as Record<string, unknown>)
      : {};
  await prisma.order.update({
    where: { id: input.order.id },
    data: {
      trackingAddress: addressIn,
      payoutAddress: String(registered?.polygon_address_in ?? '') || null,
      meta: { ...previousMeta, onrampTag: tag, onrampExpectedUsd: amountUsd },
    },
  });

  // 3. address_in arrives already URL-safe; encoding it again breaks the page.
  const url =
    `https://${domain}/process-payment.php` +
    `?address=${addressIn}` +
    `&amount=${payAmount}` +
    `&provider=${encodeURIComponent(tag)}` +
    `&email=${encodeURIComponent(input.order.buyerEmail)}` +
    `&currency=${payCurrency}`;

  return { kind: 'redirect', url };
}

/**
 * Alchemy Pay ramp, embedded rather than redirected so the buyer never leaves
 * the merchant domain. Alchemy signs the query with HMAC-SHA1 over the sorted
 * parameter string; getting the ordering wrong yields a blank iframe, which is
 * why the sort is explicit here.
 */
export function initiateAlchemyPay(input: InitiateInput): InitiateResult {
  const appId = String(input.config.appId ?? '');
  const appSecret = String(input.config.appSecret ?? '');
  const wallet = String(input.config.wallet ?? '');
  if (!appId || !appSecret || !wallet) {
    return { kind: 'error', message: 'This payment method is not configured for this store.' };
  }

  const host = input.config.test ? 'ramptest.alchemypay.org' : 'ramp.alchemypay.org';
  const query: Record<string, string> = {
    appId,
    address: wallet,
    crypto: String(input.config.crypto ?? 'USDT'),
    network: String(input.config.network ?? 'TRX'),
    fiat: input.order.currency,
    fiatAmount: fromCents(input.order.amountCents, input.order.currency),
    merchantOrderNo: input.order.ref,
    redirectUrl: `${input.origin}/o/${input.order.nonce}`,
    callbackUrl: `${input.origin}/api/webhooks/provider/alchemypay`,
    showTable: '1',
    type: 'buy',
  };
  if (input.order.buyerEmail) query.email = input.order.buyerEmail;

  const sorted = Object.keys(query)
    .sort()
    .map((k) => `${k}=${query[k]}`)
    .join('&');
  const signature = createHmac('sha1', appSecret).update(sorted).digest('base64');

  const params = new URLSearchParams(query);
  params.set('sign', signature);

  return { kind: 'iframe', url: `https://${host}/index/rampDirect?${params.toString()}`, height: 760 };
}
