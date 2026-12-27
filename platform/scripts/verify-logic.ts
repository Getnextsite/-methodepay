/**
 * Smoke-check the database-free logic of the platform.
 * Run with: npm run verify
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { API_SECTIONS, WEBHOOK_EVENT_DOCS } from '../src/lib/api-docs';
import { leastAccepted, nearAmount, overpaidBy, settleAmount, splitCents, stillNeeded } from '../src/lib/orbit/amounts';
import { safeFileName, sniffType, storageKey } from '../src/lib/confirmation/files';
import { asksForForm, withoutUpload, defaultDefinition, definitionProblem, isComplete, isPaymentId, newPaymentId, parseDefinition, validateSubmission } from '../src/lib/confirmation/profile';
import { buildPopups, countryName, parseSalesPopups, saleAge } from '../src/lib/sales-popups';
import { ONRAMP_BUTTONS, onrampButton, onrampPayCurrency } from '../src/lib/gateway/onramp-buttons';
import { DEFAULT_WHATSAPP_TEMPLATE, whatsappPreviewUrl } from '../src/lib/gateway/whatsapp';
import { decryptSecret, encryptSecret, maskSecret, orderRef, safeEqual, sha256 } from '../src/lib/crypto';
import {
  computeTotals,
  decimalString,
  formatMoney,
  fromCents,
  sanitizeCurrency,
  toCents,
} from '../src/lib/money';
import {
  PLANS,
  canUseDesign,
  canUseMethod,
  entitlementsFor, hasPlan,
  tierUnlocking,
  withinProductLimit,
  withinSeatLimit,
} from '../src/lib/entitlements';
import { readableOn, withAlpha } from '../src/lib/checkout/theme';
import { parseConfirmChannels, resolveConfirm } from '../src/lib/confirm-channels';
import { activeBump, bumpCents, orderBumpOf, parseBump, parseUpsell } from '../src/lib/offers';
import { chainOf, cleanTxid, isSolanaSignature, normalizeCoin, tronAddress } from '../src/lib/chain/networks';
import { parseChainVerify } from '../src/lib/chain/settings';
import { FINALITY_STEPS, confirmationsNeeded } from '../src/lib/orbit/finality';
import { autoVerifiable } from '../src/lib/chain/networks';
import { CRYPTO_CATALOG, addressProblem, byNetworkOrder, coinAmount, firstPerNetwork, networkInfo } from '../src/lib/crypto-catalog';
import { ORBIT_NETWORKS, tokenAt } from '../src/lib/orbit/registry';
import { providersFor } from '../src/lib/orbit/providers';
import { canonicalAddress, strictAddressProblem } from '../src/lib/orbit/address';
import { amountRules, fromUnits, toUnits, unitsFor } from '../src/lib/orbit/units';
import { watchesCoin } from '../src/lib/orbit/scan';
import { isPlatformAdminId } from '../src/lib/platform-access';
import { slotOf } from '../src/lib/orbit/slots';
import { tokenAccount } from '../src/lib/orbit/solana';
import { agreedPrice } from '../src/lib/orbit/prices';
import { parseRecovery } from '../src/lib/recovery-settings';
import { parseInvoice } from '../src/lib/invoice';
import { afterAttempt, MAX_ATTEMPTS, RETRY_DELAYS_MS } from '../src/lib/webhook-schedule';
import { afterSend, dedupeHash, NOTIFY_MAX_ATTEMPTS, smtpOutcome, telegramOutcome, timeBucket } from '../src/lib/notifications/schedule';
import { blocklistHit, isDisposableEmail, needsEmailCode, parseFraud, phoneDigits, refundBlockers, scoreRisk, suspiciousName, type RiskSignals } from '../src/lib/fraud/score';
import { bucketKey, bucketsFor, csvCell, pctChange, resolvePeriod } from '../src/lib/reports-period';
import { alertTransitions, combineStatus, parseMonitor } from '../src/lib/monitor-status';
import {
  METHOD_DEFINITIONS,
  defaultConfig,
  methodDefinition,
  secretFieldNames,
} from '../src/lib/gateway/registry';
import { ONRAMP_API_HOST, ONRAMP_CHECKOUT_HOST } from '../src/lib/gateway/onramp-hosts';

let passed = 0;
const failures: string[] = [];

function check(name: string, condition: boolean, detail = '') {
  if (condition) {
    passed += 1;
  } else {
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function eq<T>(name: string, actual: T, expected: T) {
  check(name, Object.is(actual, expected), `got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`);
}

// ---------------------------------------------------------------- crypto
{
  const secret = 'sk_live_51Hx9QwKlmNoPqRsTuVwXyZ';
  const sealed = encryptSecret(secret);
  check('encrypt produces versioned envelope', sealed.startsWith('v1.'));
  check('envelope has 4 parts', sealed.split('.').length === 4);
  eq('decrypt round-trips', decryptSecret(sealed), secret);
  check('same plaintext encrypts differently each time', encryptSecret(secret) !== sealed);
  eq('decrypt of garbage is empty', decryptSecret('not-our-format'), '');
  eq('decrypt of null is empty', decryptSecret(null), '');

  // A tampered ciphertext must fail the auth tag, not return partial data.
  const parts = sealed.split('.');
  const flipped = Buffer.from(parts[3], 'base64');
  flipped[0] = flipped[0] ^ 0xff;
  parts[3] = flipped.toString('base64');
  eq('tampered ciphertext refuses to decrypt', decryptSecret(parts.join('.')), '');

  eq('mask keeps head and tail', maskSecret('sk_live_abcdef1234'), 'sk_l••••••1234');
  eq('mask of short value hides all', maskSecret('abc'), '•••');
  eq('mask of empty is empty', maskSecret(''), '');

  check('sha256 is stable', sha256('x') === sha256('x'));
  check('safeEqual true for identical', safeEqual('abc', 'abc'));
  check('safeEqual false for different', !safeEqual('abc', 'abd'));
  check('safeEqual false for different lengths', !safeEqual('abc', 'abcd'));

  // Order refs are read aloud over WhatsApp: no I or O, prefix preserved.
  const refs = new Set<string>();
  for (let i = 0; i < 400; i += 1) refs.add(orderRef('ATL-'));
  check('order refs are unique across 400 draws', refs.size === 400, `got ${refs.size}`);
  const sample = [...refs];
  check('order refs carry the prefix', sample.every((r) => r.startsWith('ATL-')));
  check('order refs are prefix + 6', sample.every((r) => r.length === 10));
  check(
    'order ref alphabet excludes I and O',
    sample.every((r) => !/[IO]/.test(r.slice(4))),
  );
}

// ---------------------------------------------------------------- money
{
  eq('toCents from decimal string', toCents('19.99'), 1999);
  eq('toCents from comma decimal', toCents('19,99'), 1999);
  eq('toCents from number', toCents(19.99), 1999);
  eq('toCents trims spaces', toCents(' 1 234.50 '), 123450);
  eq('toCents rejects negatives', toCents('-5'), 0);
  eq('toCents of junk is zero', toCents('abc'), 0);
  eq('toCents rounds half up', toCents('0.005'), 1);
  eq('toCents for zero-decimal currency', toCents('1200', 'JPY'), 1200);

  eq('fromCents', fromCents(1999), '19.99');
  eq('fromCents zero-decimal', fromCents(1200, 'JPY'), '1200');
  eq('decimalString matches fromCents', decimalString(2500), '25.00');

  eq('sanitizeCurrency passes known', sanitizeCurrency('eur'), 'EUR');
  eq('sanitizeCurrency falls back', sanitizeCurrency('XYZ'), 'USD');
  eq('sanitizeCurrency handles junk', sanitizeCurrency(undefined), 'USD');
  eq('sanitizeCurrency keeps emerging-market codes', sanitizeCurrency('ngn'), 'NGN');

  check('formatMoney includes the amount', formatMoney(1999, 'USD').includes('19.99'));
  check('formatMoney of JPY has no decimals', !formatMoney(1200, 'JPY').includes('.'));

  const t = computeTotals({ subtotalCents: 10_000, discountCents: 2_000, shippingCents: 500 });
  eq('total = subtotal - discount + shipping', t.totalCents, 8_500);

  // A coupon worth more than the order must not produce a negative charge.
  const over = computeTotals({ subtotalCents: 1_000, discountCents: 5_000 });
  eq('discount is capped at the subtotal', over.discountCents, 1_000);
  eq('total never goes negative', over.totalCents, 0);

  const neg = computeTotals({ subtotalCents: 1_000, discountCents: -50, shippingCents: -10 });
  eq('negative discount is clamped to zero', neg.discountCents, 0);
  eq('negative shipping is clamped to zero', neg.shippingCents, 0);
}

// ---------------------------------------------------------------- plans
{
  const free = entitlementsFor({ planTier: 'FREE', trialEndsAt: null });
  eq('free tier label', free.label, 'Free');
  check('free allows whatsapp', canUseMethod(free, 'whatsapp'));
  check('free blocks stripe', !canUseMethod(free, 'stripe'));
  check('free blocks every manual slot', !canUseMethod(free, 'manual_1'));

  const starter = PLANS.STARTER;
  check('starter allows western union', canUseMethod(starter, 'western_union'));
  check('starter blocks alchemypay', !canUseMethod(starter, 'alchemypay'));
  check('starter allows manual slot 1', canUseMethod(starter, 'manual_1'));
  check('starter blocks manual slot 2', !canUseMethod(starter, 'manual_2'));
  check('starter allows LITE design', canUseDesign(starter, 'LITE'));
  check('starter blocks HERO design', !canUseDesign(starter, 'HERO'));

  const pro = PLANS.PROFESSIONAL;
  check('pro allows stripe', canUseMethod(pro, 'stripe'));
  check('pro allows all 5 manual slots', canUseMethod(pro, 'manual_5'));
  check('pro blocks a 6th manual slot', !canUseMethod(pro, 'manual_6'));
  check('pro allows HERO design', canUseDesign(pro, 'HERO'));
  check('pro has api access', pro.apiAccess);
  check('pro has no custom domain', !pro.customDomain);

  const agency = PLANS.AGENCY;
  check('agency has custom domain', agency.customDomain);
  eq('agency products are unlimited', agency.products, -1);
  check('unlimited plan is always within product limit', withinProductLimit(agency, 999_999));
  check('starter blocks the 26th product', !withinProductLimit(starter, 25));
  check('starter allows the 25th product', withinProductLimit(starter, 24));
  check('one-seat plan blocks a second seat', !withinSeatLimit(starter, 1));

  // Only a plan, or a dated allowance, lets a store take payments.
  const at = Date.now();
  check('new free store takes nothing', !hasPlan({ planTier: 'FREE', trialEndsAt: null }, at));
  check('allowance not over yet', hasPlan({ planTier: 'FREE', trialEndsAt: new Date(at + 1000) }, at));
  check('allowance over', !hasPlan({ planTier: 'FREE', trialEndsAt: new Date(at) }, at));
  check('paid plan takes payments whatever the date', hasPlan({ planTier: 'STARTER', trialEndsAt: new Date(at - 1000) }, at));

  // What a free store may set up does not change when its date passes.
  const lapsed = entitlementsFor({
    planTier: 'FREE',
    trialEndsAt: new Date(Date.now() - 86_400_000),
  });
  check('lapsed trial keeps self-serve rails', canUseMethod(lapsed, 'whatsapp'));
  check('lapsed trial still blocks card rails', !canUseMethod(lapsed, 'stripe'));

  // A paid plan is never downgraded by a stale trial date.
  const paidWithOldTrial = entitlementsFor({
    planTier: 'PROFESSIONAL',
    trialEndsAt: new Date(Date.now() - 86_400_000),
  });
  eq('paid plan ignores an expired trial date', paidWithOldTrial.tier, 'PROFESSIONAL');

  eq('cheapest tier for stripe', tierUnlocking('stripe'), 'PROFESSIONAL');
  eq('cheapest tier for whatsapp', tierUnlocking('whatsapp'), 'FREE');
  eq('cheapest tier for western_union', tierUnlocking('western_union'), 'STARTER');
  eq('unknown rail unlocks nowhere', tierUnlocking('does_not_exist'), null);
}

// ---------------------------------------------------------------- theme
{
  // The pay button must stay readable whatever palette a merchant picks.
  eq('dark text on neon mint', readableOn('#00ffa3'), '#06240f');
  eq('white text on navy', readableOn('#0a0e1a'), '#ffffff');
  eq('dark text on white', readableOn('#ffffff'), '#06240f');
  eq('white text on black', readableOn('#000000'), '#ffffff');
  eq('white text on mid violet', readableOn('#7c5cff'), '#ffffff');
  eq('malformed colour falls back safely', readableOn('nonsense'), '#000000');

  eq('withAlpha builds rgba', withAlpha('#ffffff', 0.5), 'rgba(255, 255, 255, 0.5)');
  eq('withAlpha passes through junk', withAlpha('oops', 0.5), 'oops');
}

// ---------------------------------------------------------------- registry
{
  const keys = METHOD_DEFINITIONS.map((d) => d.key);
  check('registry has no duplicate keys', new Set(keys).size === keys.length);
  check('registry covers 33 rails', keys.length === 33, `got ${keys.length}`);
  check('FinchPay is gone', !keys.includes('finchpay_btc'));
  for (const b of ONRAMP_BUTTONS) {
    check(`${b.key} has a logo tile`, existsSync(`public/rails/${b.key}.webp`));
    check(`${b.key} is sold on Professional`, (PLANS.PROFESSIONAL.methods as readonly string[]).includes(b.key));
  }
  const popNow = new Date('2026-12-13T12:00:00Z');
  const ago = (h: number) => new Date(popNow.getTime() - h * 3_600_000);
  const sale = (h: number, country: string | null = 'FR') => ({ product: 'E-book', country, paidAt: ago(h) });
  const pop = parseSalesPopups({ enabled: true, minSales: 2, messages: [' Instant   delivery ', '', 5] });
  eq('popups are off by default', parseSalesPopups(null).enabled, false);
  eq('popup messages are cleaned', pop.messages.join('|'), 'Instant delivery');
  eq('popups: too few sales shows only messages', buildPopups(pop, [sale(1)], popNow).map((p) => p.kind).join(), 'message');
  eq('popups: no orders and no messages shows nothing', buildPopups(parseSalesPopups({ enabled: true }), [], popNow).length, 0);
  eq('popups: real sale wording', buildPopups(pop, [sale(2), sale(30)], popNow)[0].title, 'Someone in France bought E-book');
  eq('popups: country can be hidden', buildPopups({ ...pop, showCountry: false }, [sale(2), sale(30)], popNow)[0].title, 'Someone bought E-book');
  eq('popups: switched off shows nothing', buildPopups({ ...pop, enabled: false }, [sale(2), sale(30)], popNow).length, 0);
  eq('popups: age is coarse', [saleAge(ago(0.2), popNow), saleAge(ago(5), popNow), saleAge(ago(30), popNow), saleAge(ago(80), popNow)].join('|'), 'in the last hour|5 hours ago|yesterday|3 days ago');
  eq('popups: bad country is dropped', countryName('France!'), null);
  eq('popups: cleared number keeps the default', parseSalesPopups({ delaySeconds: '' }).delaySeconds, 5);
  eq('popups: bad colour is dropped', parseSalesPopups({ accent: 'red;}' }).accent, '');
  // ---- confirmation engine
  const ids = new Set(Array.from({ length: 2000 }, () => newPaymentId()));
  check('payment ids: 16 chars, unambiguous alphabet', [...ids].every(isPaymentId) && ![...ids].some((id) => /[01IO]/.test(id)));
  eq('payment ids: no collisions in 2000', ids.size, 2000);
  const legacy = defaultDefinition({ methodKey: 'crypto', storeChannels: ['whatsapp'], telegram: null });
  eq('default profile keeps the old txid box', legacy.fields.map((f) => f.type + ':' + f.required).join(), 'txid:true');
  eq('default profile keeps WhatsApp optional', legacy.channels.whatsapp, 'optional');
  eq('default profile, no store txid, has no form', defaultDefinition({ methodKey: 'bank_transfer', storeChannels: { txid: false, whatsapp: true }, telegram: '@shop' }).fields.length, 0);
  const prof = parseDefinition({
    fields: [
      { label: 'Bank reference', type: 'reference', required: true },
      { label: 'Paid on', type: 'date' },
      { label: 'Read this', type: 'instructions', help: 'Use your own name', required: true },
      { label: 'Bank reference', type: 'amount' },
      { type: 'nonsense' },
    ],
    channels: { whatsapp: 'required', email: 'optional', telegram: 'bogus' },
    rule: 'all',
    expiryHours: 99999,
  });
  eq('profile: unknown type becomes text', prof.fields[4].type, 'text');
  eq('profile: duplicate labels get distinct keys', new Set(prof.fields.map((f) => f.key)).size, prof.fields.length);
  eq('profile: instructions are never required', prof.fields[2].required, false);
  eq('profile: unknown channel value is off', prof.channels.telegram, 'off');
  eq('profile: expiry is capped', prof.expiryHours, 720);
  const bad = validateSubmission(prof, { [prof.fields[1].key]: '2999-01-01', [prof.fields[3].key]: 'abc' });
  check('validation: missing required, future date, bad amount', !bad.ok && Object.keys(bad.errors).length === 3);
  const good = validateSubmission(prof, { [prof.fields[0].key]: 'TRF-88213', [prof.fields[3].key]: '49,90' });
  check('validation: good values pass, blanks optional', good.ok && good.values.length === 2);
  const tx = parseDefinition({ fields: [{ label: 'TXID', type: 'txid', required: true }] });
  check('validation: txid format enforced', !validateSubmission(tx, { [tx.fields[0].key]: 'hello' }).ok);
  check('validation: real-looking txid accepted', validateSubmission(tx, { [tx.fields[0].key]: 'a'.repeat(64) }).ok);
  eq('rule all: form alone is not enough', isComplete(prof, { formSubmitted: true, channelsOpened: [] }), false);
  eq('rule all: form + required channel completes', isComplete(prof, { formSubmitted: true, channelsOpened: ['whatsapp'] }), true);
  const anyRule = { ...prof, rule: 'any' as const };
  eq('rule any: one channel completes', isComplete(anyRule, { formSubmitted: false, channelsOpened: ['email'] }), true);
  eq('rule any: nothing done is not complete', isComplete(anyRule, { formSubmitted: false, channelsOpened: [] }), false);
  check('profile with no way to confirm is refused', definitionProblem(parseDefinition({})) !== null);
  // ---- receipt files
  const head = (...b: number[]) => new Uint8Array([...b, ...new Array(16).fill(0)]);
  eq('receipt: jpeg by its bytes', sniffType(head(0xff, 0xd8, 0xff, 0xe0))?.ext, 'jpg');
  eq('receipt: png by its bytes', sniffType(head(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))?.ext, 'png');
  eq('receipt: webp by its bytes', sniffType(head(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50))?.ext, 'webp');
  eq('receipt: pdf by its bytes', sniffType(head(0x25, 0x50, 0x44, 0x46, 0x2d))?.ext, 'pdf');
  eq('receipt: html refused', sniffType(new TextEncoder().encode('<html><script>alert(1)</script></html>')), null);
  eq('receipt: svg refused', sniffType(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
  eq('receipt: tiny file refused', sniffType(new Uint8Array([0xff, 0xd8, 0xff])), null);
  eq('receipt: name stripped of paths and markup', safeFileName('../../etc/<b>pass</b>wd.php', 'png'), 'etcbpassbwd.png');
  eq('receipt: empty name gets a default', safeFileName('???.exe', 'pdf'), 'receipt.pdf');
  eq('receipt: storage key layout', storageKey('acc', 'conf', 'f1', 'jpg'), 'receipts/acc/conf/f1.jpg');
  const uploadOnly = parseDefinition({ fields: [], channels: {}, upload: 'required' });
  eq('upload alone is a way to confirm', definitionProblem(uploadOnly), null);
  eq('upload alone makes a form', asksForForm(uploadOnly), true);
  eq('no storage: upload switched off', withoutUpload(uploadOnly).upload, 'off');
  check('no storage: upload-only profile has no form left', !asksForForm(withoutUpload(uploadOnly)));
  eq('rule all: upload required waits for the form', isComplete({ ...uploadOnly, rule: 'all' }, { formSubmitted: false, channelsOpened: [] }), false);
  eq('interac is charged in CAD', onrampPayCurrency('interac'), 'CAD');
  eq('paypal is charged in USD', onrampPayCurrency('paypal'), 'USD');
  check('provider tags are unique', new Set(ONRAMP_BUTTONS.map((b) => b.tag)).size === ONRAMP_BUTTONS.length);

  const wa = decodeURIComponent(
    whatsappPreviewUrl(
      { number: '212600000000', template: DEFAULT_WHATSAPP_TEMPLATE },
      { product: 'E-book', amount: '$49.00', amountPlain: '49.00', currency: 'USD' },
    ),
  );
  check('whatsapp QR names product and amount', wa.includes('Product: E-book') && wa.includes('Amount: $49.00'));
  check('whatsapp QR has no leftover placeholder or blank line', !/[{}]/.test(wa) && !/My name|Order \n/.test(wa));
  // UPI was retired: the upstream dropped the provider id, so the button could
  // only ever dead-end. Guard against it being pasted back in.
  check('no retired upi rail', !keys.includes('op_upi'), 'op_upi is back in the registry');

  for (const def of METHOD_DEFINITIONS) {
    check(`${def.key} has a label`, def.defaultLabel.length > 0);
    check(`${def.key} has a setup hint`, def.setupHint.length > 0);
    check(`${def.key} has a tone`, /^#[0-9a-f]{6}$/i.test(def.tone));
    check(
      `${def.key} field names are unique`,
      new Set(def.fields.map((f) => f.name)).size === def.fields.length,
    );
    // Every rail must refuse to go live on an empty config, except the three
    // whose readiness is resolved from other tables (wallets, shared wallet).
    const externallyResolved = def.key === 'crypto' || def.key.startsWith('op_') || def.key === 'amazon_giftcard';
    if (!externallyResolved) {
      check(`${def.key} is not ready when unconfigured`, !def.isReady({}));
    }
  }

  eq('stripe secrets are declared', secretFieldNames('stripe').join(','), 'secretKey,webhookSecret');
  eq('paypal secret is declared', secretFieldNames('paypal').join(','), 'clientSecret');
  eq('whatsapp has no secrets', secretFieldNames('whatsapp').length, 0);

  check('stripe is ready with a secret key', methodDefinition('stripe')!.isReady({ secretKey: 'sk_x' }));
  check(
    'stripe is not ready with only a publishable key',
    !methodDefinition('stripe')!.isReady({ publishableKey: 'pk_x' }),
  );
  check(
    'bank transfer needs holder and iban',
    !methodDefinition('bank_transfer')!.isReady({ holderName: 'A' }) &&
      methodDefinition('bank_transfer')!.isReady({ holderName: 'A', iban: 'B' }),
  );
  check(
    'whitespace-only values do not count as configured',
    !methodDefinition('whatsapp')!.isReady({ number: '   ' }),
  );

  // The rail must point at our own white-label, never back at the provider
  // the platform was ported away from.
  eq('onramppay defaults to our checkout host', defaultConfig('onramppay').domain, ONRAMP_CHECKOUT_HOST);
  eq('onramppay defaults to our api host', defaultConfig('onramppay').apiDomain, ONRAMP_API_HOST);
  check(
    'no rail default points at onramp-pay.com',
    !JSON.stringify(METHOD_DEFINITIONS).includes('onramp-pay.com'),
    'a default still references the old provider',
  );
  eq('binance button carries its tag', onrampButton('op_binance')?.tag, 'binance');
  eq('unknown rail has no defaults', Object.keys(defaultConfig('nope')).length, 0);
  eq('onramppay minimum is 30 USD', methodDefinition('onramppay')!.minUsd, 30);
}

// ---------------------------------------------------------------- confirmation channels
{
  const base = { whatsappNumber: '+212 600-000041', supportEmail: 'help@shop.test', message: 'Order MP-ABC123', subject: 'Order MP-ABC123' };
  const on = (c: Partial<ReturnType<typeof parseConfirmChannels>>) =>
    resolveConfirm({ ...base, channels: { txid: false, whatsapp: false, email: false, emailTo: '', ...c } });

  eq('legacy array keeps the TXID form on', parseConfirmChannels(['whatsapp']).txid, true);
  eq('legacy array reads whatsapp', parseConfirmChannels(['whatsapp']).whatsapp, true);
  eq('legacy array leaves email off', parseConfirmChannels(['whatsapp']).email, false);
  eq('object shape is read as stored', parseConfirmChannels({ txid: false, whatsapp: true, email: true, emailTo: ' a@b.co ' }).emailTo, 'a@b.co');
  eq('missing value falls back to defaults', parseConfirmChannels(null).txid, true);

  const all = on({ txid: true, whatsapp: true, email: true });
  check('all three: whatsapp link uses digits only', all.whatsappUrl?.startsWith('https://wa.me/212600000041?text=') === true);
  check('all three: whatsapp message carries the reference', decodeURIComponent(all.whatsappUrl ?? '').includes('MP-ABC123'));
  check('all three: email falls back to the support inbox', all.emailUrl?.startsWith('mailto:help@shop.test?') === true);
  check('all three: email body carries the reference', decodeURIComponent(all.emailUrl ?? '').includes('MP-ABC123'));
  eq('all three: TXID form shown', all.txid, true);

  const wa = on({ whatsapp: true });
  check('whatsapp only: no email, no TXID', wa.whatsappUrl !== null && wa.emailUrl === null && wa.txid === false);
  const mail = on({ email: true, emailTo: 'pay@shop.test' });
  check('email only: own inbox wins over support', mail.emailUrl?.startsWith('mailto:pay@shop.test?') === true && mail.txid === false);
  const both = on({ whatsapp: true, email: true });
  check('whatsapp + email: no TXID form', both.whatsappUrl !== null && both.emailUrl !== null && both.txid === false);
  const tx = on({ txid: true });
  check('TXID only: no messaging links', tx.txid && tx.whatsappUrl === null && tx.emailUrl === null);

  eq('nothing ticked still leaves a way to confirm', on({}).txid, true);
  const noNumber = resolveConfirm({ ...base, whatsappNumber: '', channels: { txid: false, whatsapp: true, email: false, emailTo: '' } });
  check('whatsapp ticked without a number falls back to TXID', noNumber.whatsappUrl === null && noNumber.txid === true);
}

// ---------------------------------------------------------------- order bump & upsell
{
  const live = { enabled: true, title: 'Priority setup', priceCents: 1900, originalPriceCents: 3900 };

  eq('bump: price taken from settings', bumpCents(live, true, true), 1900);
  eq('bump: nothing added when not ticked', bumpCents(live, true, false), 0);
  eq('bump: nothing added without the offers plan', bumpCents(live, false, true), 0);
  eq('bump: switched off adds nothing', bumpCents({ ...live, enabled: false }, true, true), 0);
  eq('bump: no title means no bump', activeBump({ ...live, title: '' }, true), null);
  eq('bump: zero price means no bump', activeBump({ ...live, priceCents: 0 }, true), null);
  eq('bump: negative price is ignored', parseBump({ ...live, priceCents: -500 }).priceCents, 0);
  eq('bump: http image rejected', parseBump({ ...live, imageUrl: 'http://x.test/a.png' }).imageUrl, '');
  eq('bump: https image kept', parseBump({ ...live, imageUrl: 'https://x.test/a.png' }).imageUrl, 'https://x.test/a.png');
  eq('bump: empty settings use the default headline', parseBump({}).headline, 'One-time offer — add it to your order');

  eq('upsell: blank labels fall back', parseUpsell({ acceptLabel: '  ' }).acceptLabel, 'Yes, add this to my order');
  eq('upsell: off by default', parseUpsell(null).enabled, false);

  eq('order meta: bump read back', orderBumpOf({ orderBump: { title: 'Priority setup', amountCents: 1900 } })?.amountCents, 1900);
  eq('order meta: no bump recorded', orderBumpOf({ customFields: {} }), null);
}

// ---------------------------------------------------------------- crypto verification
{
  eq('network: USDT TRC20 is TRON', chainOf('USDT', 'TRC20'), 'tron');
  eq('network: USDT ERC20 is Ethereum', chainOf('USDT', 'ERC20'), 'eth');
  eq('network: USDT BEP20 is BSC', chainOf('USDT', 'BEP20'), 'bsc');
  eq('network: USDC Polygon is Polygon', chainOf('USDC', 'Polygon'), 'polygon');
  eq('network: BTC Bitcoin is Bitcoin', chainOf('BTC', 'Bitcoin'), 'btc');
  eq('network: LTC is Litecoin', chainOf('LTC', 'Litecoin'), 'ltc');
  eq('network: ETH on Base is not guessed as Ethereum', chainOf('ETH', 'Base'), null);
  eq('network: USDC on Solana is Solana', chainOf('USDC', 'Solana'), 'solana');
  eq('network: SOL on Solana is Solana', chainOf('SOL', 'Solana'), 'solana');
  eq('network: SOL on BNB Chain is not guessed', chainOf('SOL', 'BEP20'), null);
  eq('network: SOL with no network is not guessed', chainOf('SOL', ''), null);
  eq('network: BTC Lightning is not checked', chainOf('BTC', 'Lightning'), null);
  eq('network: USDT with no network is not guessed', chainOf('USDT', ''), null);

  eq('coin: USDC.e counts as USDC', normalizeCoin('USDC.e'), 'USDC');
  eq('coin: MATIC is POL', normalizeCoin('matic'), 'POL');

  eq('txid: 0x prefix stripped', cleanTxid('0x' + 'AB'.repeat(32)), 'ab'.repeat(32));
  eq('txid: whitespace trimmed', cleanTxid('  ' + 'cd'.repeat(32) + ' '), 'cd'.repeat(32));
  eq('txid: too short rejected', cleanTxid('abc123'), null);
  const sig = '4mzfaiL63zkiCUhbabbLRvRBheZiQH8HLC6RNkduoijz1JPYN3p5MuVf1sfMyrFyCHUgmvhXZtPx2782hXd9vhRr';
  eq('txid: a Solana signature keeps its capitals', cleanTxid(` ${sig} `), sig);
  eq('txid: a Solana signature with a letter missing is refused', cleanTxid(sig.slice(0, -2)), null);
  eq('txid: a Solana address is not a transaction', isSolanaSignature('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'), false);
  eq('solana: the token account is the known one', tokenAccount('5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'), 'FzbcyEZ9m8xjtergWgWDq7mfPoHEbboBF791B6cTpzbq');
  eq('txid: non-hex rejected', cleanTxid('z'.repeat(64)), null);

  // Known pair: USDT's TRC-20 contract in hex and base58.
  eq('tron: hex to base58', tronAddress('41a614f803b6fd780986a42c78ec9c7f77e6ded13c'), 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t');
  eq('tron: bare 20-byte hex', tronAddress('a614f803b6fd780986a42c78ec9c7f77e6ded13c'), 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t');

  eq('verify settings: on and automatic by default', JSON.stringify(parseChainVerify({})), JSON.stringify({ enabled: true, mode: 'auto', watch: false, shortBps: 0, finality: 'fixed' }));
  eq('verify settings: only the offered shortfalls are kept', [parseChainVerify({ shortBps: 100 }).shortBps, parseChainVerify({ shortBps: 300 }).shortBps, parseChainVerify({ shortBps: '100' }).shortBps].join(), '100,0,0');
  eq('verify settings: review mode kept', parseChainVerify({ mode: 'review' }).mode, 'review');
  eq('finality: only the offered choice is kept', [parseChainVerify({ finality: 'size' }).finality, parseChainVerify({ finality: 'none' }).finality].join(), 'size,fixed');
  eq('finality: fixed ignores the size', [5, 50_000, null].map((usd) => confirmationsNeeded('btc', 'fixed', usd)).join(), '1,1,1');
  eq('finality: bitcoin by size, at the edges', [5, 99.99, 100, 999.99, 1_000, 9_999, 10_000].map((usd) => confirmationsNeeded('btc', 'size', usd)).join(), '1,1,1,1,3,3,6');
  eq('finality: no known worth asks for the most', [null, NaN].map((usd) => confirmationsNeeded('eth', 'size', usd)).join(), '96,96');
  eq('finality: the second step is the registry, and a larger order never needs fewer', ORBIT_NETWORKS.every((n) => FINALITY_STEPS[1].needs[n.id] === n.confirmations && FINALITY_STEPS.every((s, i) => s.needs[n.id] >= 1 && (!i || s.needs[n.id] >= FINALITY_STEPS[i - 1].needs[n.id]))), true);
  eq('verify settings: can be switched off', parseChainVerify({ enabled: false }).enabled, false);
}

// ---------------------------------------------------------------- recovery & invoices
{
  eq('recovery: on by default', parseRecovery({}).enabled, true);
  eq('recovery: default delay 1h', parseRecovery({}).delayHours, 1);
  eq('recovery: delay above 48h rejected', parseRecovery({ delayHours: 200 }).delayHours, 1);
  eq('recovery: coupon upper-cased', parseRecovery({ couponCode: ' save10 ' }).couponCode, 'SAVE10');
  eq('recovery: blank subject falls back', parseRecovery({ subject: '  ' }).subject.includes('{product}'), true);
  eq('invoice: fields trimmed', parseInvoice({ taxId: '  FR123 ' }).taxId, 'FR123');
  eq('invoice: missing fields are blank', parseInvoice(null).businessName, '');
}

// ---------------------------------------------------------------- webhook retries
{
  const t0 = Date.UTC(2026, 0, 1);
  eq('webhook: 200 is delivered', afterAttempt(1, 200, t0).status, 'delivered');
  eq('webhook: 204 is delivered', afterAttempt(1, 204, t0).status, 'delivered');
  eq('webhook: 500 is retried', afterAttempt(1, 500, t0).status, 'retrying');
  eq('webhook: first retry after 1 min', afterAttempt(1, 500, t0).nextAttemptAt?.getTime(), t0 + 60_000);
  eq('webhook: second retry after 5 min', afterAttempt(2, 503, t0).nextAttemptAt?.getTime(), t0 + 300_000);
  eq('webhook: timeout (no response) is retried', afterAttempt(1, null, t0).status, 'retrying');
  eq('webhook: 404 fails at once', afterAttempt(1, 404, t0).status, 'failed');
  eq('webhook: 401 fails at once', afterAttempt(1, 401, t0).status, 'failed');
  eq('webhook: 429 is retried', afterAttempt(1, 429, t0).status, 'retrying');
  eq('webhook: 408 is retried', afterAttempt(1, 408, t0).status, 'retrying');
  eq('webhook: gives up after the last attempt', afterAttempt(MAX_ATTEMPTS, 500, t0).status, 'failed');
  eq('webhook: last retry is scheduled', afterAttempt(MAX_ATTEMPTS - 1, 500, t0).status, 'retrying');
  eq('webhook: 6 retries in the schedule', RETRY_DELAYS_MS.length, 6);
  eq('webhook: a 3xx redirect is retried, not followed', afterAttempt(1, 301, t0).status, 'retrying');
}

// ---------------------------------------------------------------- fraud scoring
{
  const settings = parseFraud({});
  const base: RiskSignals = {
    email: 'amina@gmail.com',
    name: 'Amina Khalil',
    amountCents: 4900,
    buyerCountry: 'MA',
    ipCountry: 'MA',
    ip: '41.0.0.1',
    emailOrdersLastHour: 0,
    ipOrdersLastHour: 0,
    unpaidLastWeek: 0,
    paidBefore: 0,
    averageOrderCents: 0,
    paymentMethod: 'crypto',
  };
  const clean = scoreRisk(base, settings);
  eq('fraud: ordinary buyer scores 0', clean.score, 0);
  eq('fraud: ordinary buyer is low', clean.level, 'low');
  eq('fraud: ordinary buyer not blocked', clean.blocked, false);

  eq('fraud: defaults on, not blocking', JSON.stringify([settings.enabled, settings.blockHigh]), '[true,false]');
  eq('fraud: medium never above high', parseFraud({ mediumAt: 90, highAt: 50 }).mediumAt, 50);
  eq('fraud: countries cleaned', parseFraud({ blockedCountries: 'ng, kp ,xyz' }).blockedCountries.join(','), 'NG,KP');
  eq('fraud: blocklist from lines', parseFraud({ blocklist: 'A@x.com\n@bad.io\n\n1.2.3.4' }).blocklist.length, 3);

  eq('fraud: mailinator is disposable', isDisposableEmail('x@mailinator.com'), true);
  eq('fraud: subdomain of disposable', isDisposableEmail('x@eu.yopmail.com'), true);
  eq('fraud: gmail is not disposable', isDisposableEmail('x@gmail.com'), false);

  eq('fraud: blocklist email match', blocklistHit(['bad@x.com'], { email: 'BAD@x.com' }), 'bad@x.com');
  eq('fraud: blocklist domain match', blocklistHit(['@x.com'], { email: 'a@mail.x.com' }), '@x.com');
  eq('fraud: blocklist ip match', blocklistHit(['9.9.9.9'], { email: 'a@b.com', ip: '9.9.9.9' }), '9.9.9.9');
  eq('fraud: blocklist no match', blocklistHit(['@x.com'], { email: 'a@notx.com' }), null);

  eq('fraud: single letter name is suspicious', suspiciousName('A'), true);
  eq('fraud: keyboard mash is suspicious', suspiciousName('asdfgh jkl'), true);
  eq('fraud: real name is fine', suspiciousName('Jean-Pierre Dubois'), false);
  eq('fraud: arabic name is fine', suspiciousName('أمينة خليل'), false);

  const listed = scoreRisk(base, parseFraud({ blocklist: ['amina@gmail.com'] }));
  eq('fraud: blocklisted buyer is blocked', listed.blocked, true);
  eq('fraud: blocklisted buyer scores 100', listed.score, 100);

  const country = scoreRisk({ ...base, ipCountry: 'NG' }, parseFraud({ blockedCountries: ['NG'] }));
  eq('fraud: blocked connecting country refused', country.blocked, true);

  const mismatch = scoreRisk({ ...base, ipCountry: 'US' }, settings);
  eq('fraud: country mismatch adds 20', mismatch.score, 20);

  const velocity = scoreRisk({ ...base, emailOrdersLastHour: 3, ipOrdersLastHour: 5, email: 'z@yopmail.com' }, settings);
  eq('fraud: velocity + throwaway is high', velocity.level, 'high');
  eq('fraud: high risk only flagged by default', velocity.blocked, false);
  eq('fraud: high risk blocked when asked', scoreRisk({ ...base, emailOrdersLastHour: 3, ipOrdersLastHour: 5, email: 'z@yopmail.com' }, parseFraud({ blockHigh: true })).blocked, true);

  const returning = scoreRisk({ ...base, ipCountry: 'US', paidBefore: 4 }, settings);
  eq('fraud: returning customer offsets a mismatch', returning.score, 0);

  const big = scoreRisk({ ...base, amountCents: 60_000, averageOrderCents: 5_000 }, settings);
  eq('fraud: large order flagged', big.reasons.some((r) => r.code === 'large_order'), true);
  const limit = scoreRisk({ ...base, amountCents: 60_000 }, parseFraud({ maxAmountCents: 50_000 }));
  eq('fraud: over review limit flagged', limit.reasons.some((r) => r.code === 'over_limit'), true);

  const off = scoreRisk(base, parseFraud({ enabled: false, blocklist: ['amina@gmail.com'] }));
  eq('fraud: switched off never blocks', off.blocked, false);
  eq('fraud: score never above 100', scoreRisk({ ...base, email: 'q@yopmail.com', emailOrdersLastHour: 9, ipOrdersLastHour: 9, ipCountry: 'US', unpaidLastWeek: 5, name: 'x', paymentMethod: 'amazon_giftcard' }, parseFraud({ blocklist: ['q@yopmail.com'] })).score, 100);
}

// ---------------------------------------------------------------- checkout protection
{
  const off = parseFraud({});
  eq('protect: every new rule is off by default', JSON.stringify([off.verifyEmail, off.refundWaitHours, off.refundMax, off.refundAutoBlock]), '[false,0,0,false]');
  eq('protect: codes off means no code', needsEmailCode(off, { amountCents: 9_999_999, level: 'high' }), false);
  const on = parseFraud({ verifyEmail: true, verifyAboveCents: 10_000 });
  eq('protect: code at the amount', needsEmailCode(on, { amountCents: 10_000, level: 'low' }), true);
  eq('protect: no code below it', needsEmailCode(on, { amountCents: 9_999, level: 'low' }), false);
  eq('protect: code for a risky small order', needsEmailCode(on, { amountCents: 1, level: 'medium' }), true);
  eq('protect: risky orders can be left out', needsEmailCode(parseFraud({ ...on, verifyRisky: false }), { amountCents: 1, level: 'high' }), false);
  eq('protect: zero asks everyone', needsEmailCode(parseFraud({ ...on, verifyAboveCents: 0 }), { amountCents: 1, level: 'low' }), true);

  const now = new Date('2026-12-19T12:00:00Z');
  const ago = (h: number) => new Date(now.getTime() - h * 3_600_000);
  const wait = parseFraud({ refundWaitHours: 24 });
  eq('refund: no rules, no blockers', refundBlockers(off, { createdAt: now, priorRefunds: 50 }, now).length, 0);
  eq('refund: too early', /1 hour to go/.test(refundBlockers(wait, { createdAt: ago(23.5), priorRefunds: 0 }, now)[0] ?? ''), true);
  eq('refund: after the wait', refundBlockers(wait, { createdAt: ago(24), priorRefunds: 0 }, now).length, 0);
  eq('refund: at the limit', refundBlockers(parseFraud({ refundMax: 2 }), { createdAt: ago(99), priorRefunds: 2 }, now).length, 1);
  eq('refund: under the limit', refundBlockers(parseFraud({ refundMax: 2 }), { createdAt: ago(99), priorRefunds: 1 }, now).length, 0);

  eq('phone: digits only', phoneDigits('+212 (600) 123-456'), '212600123456');
  eq('phone: an IP address is not a phone', phoneDigits('198.51.100.12'), '');
  eq('phone: an email is not a phone', phoneDigits('a@b.com'), '');
  const buyer = { email: 'a@b.com', phone: '0600123456' };
  eq('phone: matches with or without country code', blocklistHit(['+212 600 123 456'], buyer), '+212 600 123 456');
  eq('phone: a different number does not', blocklistHit(['+212600123457'], buyer), null);
  eq('phone: no phone given never matches', blocklistHit(['+212600123456'], { email: 'a@b.com' }), null);
}

// ---------------------------------------------------------------- orbit
{
  eq('units: 25.0413 USDT', String(toUnits('25.0413', 6)), '25041300');
  eq('units: back again', fromUnits(25041300n, 6), '25.0413');
  eq('units: below one', fromUnits(1n, 6), '0.000001');
  eq('units: whole', fromUnits(3000000n, 6), '3');
  eq('units: beyond what a float can hold', fromUnits(toUnits('123456789012345678.123456', 6), 6), '123456789012345678.123456');
  eq('units: $29.00 at $1', String(unitsFor(2900, 100, '1', 6, 100n)), '29000000');
  eq('units: $25 in TRX at 0.2830610 rounds up to 0.001', String(unitsFor(2500, 100, '0.2830610000', 6, 1000n)), '88321000');
  eq('units: 5000 yen has no cents', String(unitsFor(5000, 1, '150', 6, 100n)), '33333400');
  eq('units: the step is $0.0001 with 18 decimals too', String(amountRules('USDT', 18).step), '100000000000000');
  eq('units: and with 6', String(amountRules('USDT', 6).step), '100');
  eq('watch: USDT on BNB Chain', watchesCoin('bsc', 'USDT'), true);
  eq('watch: BNB itself', watchesCoin('bsc', 'BNB'), true);
  eq('watch: ETH is not a coin of BNB Chain', watchesCoin('bsc', 'ETH'), false);
  eq('units: ETH is told apart by at most 0.0000999', fromUnits(amountRules('ETH', 18).step * BigInt(amountRules('ETH', 18).spread), 18), '0.0000999');
  eq('watch: BTC', watchesCoin('btc', 'BTC'), true);
  eq('platform: nobody without a list', isPlatformAdminId('u1', ''), false);
  eq('platform: an empty ID never matches', isPlatformAdminId('', ' , '), false);
  eq('platform: listed', isPlatformAdminId('u2', 'u1, u2'), true);
  eq('platform: part of an ID is not enough', isPlatformAdminId('u', 'u1,u2'), false);
  eq('slot: one spelling per Ethereum address', slotOf('eth', '0xAbC', 'USDT', 5n), 'eth:0xabc:USDT:5');
  eq('slot: TRON addresses keep their capitals', slotOf('tron', 'TAb', 'USDT', 5n), 'tron:TAb:USDT:5');
  const src = (...p: number[]) => p.map((price, i) => ({ source: String(i), price }));
  eq('price: a dollar coin is a dollar', agreedPrice('USDT', 'USD', src(0.9994, 1.0003, 0.9999))?.price, '1');
  eq('price: unless it has lost its peg', agreedPrice('USDT', 'USD', src(0.91, 0.912, 0.905))?.price, '0.9100000000');
  eq('price: one wild source is dropped', agreedPrice('TRX', 'USD', src(0.28, 0.281, 2.8))?.sources.length, 2);
  eq('price: two that disagree lock nothing', agreedPrice('TRX', 'USD', src(0.28, 0.4)), null);
  eq('price: one source locks nothing', agreedPrice('TRX', 'USD', src(0.28, NaN)), null);

  eq('orbit: USDT on BNB Chain has 18 decimals', tokenAt('bsc', '0x55D398326F99059FF775485246999027B3197955')?.decimals, 18);
  eq('orbit: an unknown contract is no token', tokenAt('eth', '0x1111111111111111111111111111111111111111'), null);
  eq('orbit: a contract is not valid on another chain', tokenAt('bsc', '0xdac17f958d2ee523a2206206994597c13d831ec7'), null);
  eq('orbit: TRON contracts are case-sensitive', tokenAt('tron', 'tr7nhqjekqxgtci8q8zy4pl8otszgjlj6t'), null);
  eq('orbit: every network can be verified', ORBIT_NETWORKS.every((n) => n.verifiable), true);
  eq('orbit: every readable chain has a source', ORBIT_NETWORKS.filter((n) => n.verifiable).every((n) => providersFor(n.id as 'btc', {}).length > 0), true);
  eq('orbit: only Litecoin has no backup', ORBIT_NETWORKS.filter((n) => n.verifiable && providersFor(n.id as 'btc', {}).length < 2).map((n) => n.id).join(), 'ltc');
  const paid = providersFor('eth', { ORBIT_RPC_ETH: 'https://node.example/v2/SECRET, http://plain.example' });
  eq('orbit: your own node is tried first', paid[0].url, 'https://node.example/v2/SECRET');
  eq('orbit: its key stays out of the name', paid[0].id, 'eth:node.example');
  eq('orbit: an unencrypted node is refused', paid.some((p) => p.url.startsWith('http:')), false);
  eq('orbit: the TronGrid key goes to TronGrid only', providersFor('tron', { TRONGRID_API_KEY: 'k' }).map((p) => Boolean(p.headers)).join(), 'true,false');

  const bad = (c: string, n: string, a: string) => strictAddressProblem(c, n, a) !== null;
  eq('address: good TRON', bad('USDT', 'TRC20', 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t'), false);
  eq('address: one wrong TRON letter', bad('USDT', 'TRC20', 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6u'), true);
  eq('address: good legacy BTC', bad('BTC', 'Bitcoin', '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa'), false);
  eq('address: wrong legacy BTC', bad('BTC', 'Bitcoin', '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNb'), true);
  eq('address: good segwit BTC (BIP-173)', bad('BTC', 'Bitcoin', 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4'), false);
  eq('address: wrong segwit BTC', bad('BTC', 'Bitcoin', 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t5'), true);
  eq('address: good taproot BTC (BIP-350)', bad('BTC', 'Bitcoin', 'bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0'), false);
  eq('address: good EVM (EIP-55)', bad('ETH', 'ERC20', '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed'), false);
  eq('address: wrong EVM capitals', bad('ETH', 'ERC20', '0x5AAeb6053F3E94C9b9A09f33669435E7Ef1BeAed'), true);
  eq('address: lower-case EVM has no checksum', bad('ETH', 'ERC20', '0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed'), false);
  eq('address: good Solana', bad('USDC', 'Solana', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'), false);
  eq('address: EVM spelling is unified', canonicalAddress('0x5AAEB6053F3E94C9B9A09F33669435E7EF1BEAED'), '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed');

  const rows = [{ network: 'ERC20', i: 1 }, { network: 'TRC20', i: 2 }, { network: 'TRC-20', i: 3 }];
  eq('checkout: one address per network', firstPerNetwork('USDT', rows).map((r) => r.i).join(), '1,2');
  eq('checkout: catalog order by default', byNetworkOrder('USDT', rows.slice(0, 2)).map((r) => r.i).join(), '2,1');
  eq('checkout: preferred network first', byNetworkOrder('USDT', [{ network: 'ERC20', preferredNetwork: true }, { network: 'TRC20' }]).map((r) => r.network).join(), 'ERC20,TRC20');
}

// ---------------------------------------------------------------- crypto catalog
{
  eq('catalog: every coin has a network', CRYPTO_CATALOG.every((c) => c.networks.length > 0), true);
  eq('catalog: symbols unique', new Set(CRYPTO_CATALOG.map((c) => c.symbol)).size, CRYPTO_CATALOG.length);
  eq('catalog: network ids unique per coin', CRYPTO_CATALOG.every((c) => new Set(c.networks.map((n) => n.id)).size === c.networks.length), true);

  eq('address: TRC20 accepts a Tron address', addressProblem('USDT', 'TRC20', 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t'), null);
  eq('address: TRC20 refuses an EVM address', addressProblem('USDT', 'TRC20', '0x' + 'a'.repeat(40)) !== null, true);
  eq('address: ERC20 accepts 0x address', addressProblem('USDT', 'ERC20', '0x' + 'A1'.repeat(20)), null);
  eq('address: ERC20 refuses a Tron address', addressProblem('USDC', 'ERC20', 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t') !== null, true);
  eq('address: BTC bech32 accepted', addressProblem('BTC', 'Bitcoin', 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq'), null);
  eq('address: BTC legacy accepted', addressProblem('BTC', 'Bitcoin', '1BoatSLRHtKNngkdXEeobR76b53LETtpyT'), null);
  eq('address: BTC refuses a Litecoin address', addressProblem('BTC', 'Bitcoin', 'ltc1qg42tkwuuxefutzxezdkdel39gfstuap288mfea') !== null, true);
  eq('address: LTC accepted', addressProblem('LTC', 'Litecoin', 'ltc1qg42tkwuuxefutzxezdkdel39gfstuap288mfea'), null);
  eq('address: spaces refused', addressProblem('USDT', 'TRC20', 'TR7N Hqje') !== null, true);
  eq('address: Lightning not pattern-checked', addressProblem('BTC', 'Lightning', 'lnurl1dp68gurn8ghj7'), null);
  eq('address: unknown coin not checked', addressProblem('AVAX', 'C-Chain', 'anything'), null);

  eq('network: old free text "Tron (TRC-20)" found', networkInfo('USDT', 'trc-20')?.id, 'TRC20');
  eq('network: label for BEP20', networkInfo('USDT', 'BEP20')?.label, 'BNB Smart Chain (BEP-20)');

  eq('amount: $39 at BTC 60000', coinAmount(3900, 2, 60000, 8), '0.00065000');
  eq('amount: rounds up, never down', coinAmount(1000, 2, 3, 2), '3.34');
  eq('amount: stable 1:1', coinAmount(3900, 2, 1, 2), '39.00');

  eq('verify: USDT on TRC20', autoVerifiable('USDT', 'TRC20'), true);
  eq('verify: BTC on Bitcoin', autoVerifiable('BTC', 'Bitcoin'), true);
  eq('verify: BTC on BEP20 is not', autoVerifiable('BTC', 'BEP20'), false);
  eq('verify: ETH on BEP20 is not', autoVerifiable('ETH', 'BEP20'), false);
  eq('verify: BNB on BEP20', autoVerifiable('BNB', 'BEP20'), true);
  eq('verify: DAI is not', autoVerifiable('DAI', 'ERC20'), false);
  eq('verify: USDC on Solana', autoVerifiable('USDC', 'Solana'), true);
  eq('verify: USDC on Polygon', autoVerifiable('USDC', 'Polygon'), true);
}

// ---------------------------------------------------------------- report periods
{
  const now = new Date(Date.UTC(2026, 10, 16, 15, 30));
  const p30 = resolvePeriod({ range: '30d' }, now);
  eq('reports: 30d ends tomorrow 00:00', p30.to.toISOString(), '2026-11-17T00:00:00.000Z');
  eq('reports: 30d starts 30 days earlier', p30.from.toISOString(), '2026-10-18T00:00:00.000Z');
  eq('reports: previous period same length', p30.prevTo.getTime() - p30.prevFrom.getTime(), p30.to.getTime() - p30.from.getTime());
  eq('reports: 30d is daily', p30.bucket, 'day');
  eq('reports: 30 daily buckets', bucketsFor(p30).length, 30);

  const mtd = resolvePeriod({ range: 'mtd' }, now);
  eq('reports: this month starts on the 1st', mtd.from.toISOString().slice(0, 10), '2026-11-01');
  const last = resolvePeriod({ range: 'last_month' }, now);
  eq('reports: last month', [last.from.toISOString().slice(0, 10), last.to.toISOString().slice(0, 10)].join(' '), '2026-10-01 2026-11-01');
  eq('reports: 90d is weekly', resolvePeriod({ range: '90d' }, now).bucket, 'week');
  eq('reports: 12 months is monthly', resolvePeriod({ range: '12m' }, now).bucket, 'month');
  eq('reports: 12 months has 12 buckets', bucketsFor(resolvePeriod({ range: '12m' }, now)).length, 12);

  const custom = resolvePeriod({ range: 'custom', from: '2026-02-01', to: '2026-02-28' }, now);
  eq('reports: custom range inclusive end', custom.to.toISOString().slice(0, 10), '2026-03-01');
  eq('reports: reversed custom range falls back', resolvePeriod({ range: 'custom', from: '2026-03-01', to: '2026-02-01' }, now).key, '30d');
  eq('reports: unknown range falls back', resolvePeriod({ range: 'forever' }, now).key, '30d');

  eq('reports: week buckets start Monday', bucketKey(new Date(Date.UTC(2026, 10, 15)), 'week'), '2026-11-09');
  eq('reports: pct up', pctChange(150, 100), 50);
  eq('reports: pct down', pctChange(50, 100), -50);
  eq('reports: pct from zero is unknown', pctChange(10, 0), null);

  eq('csv: plain', csvCell('abc'), 'abc');
  eq('csv: comma quoted', csvCell('a,b'), '"a,b"');
  eq('csv: quotes doubled', csvCell('say "hi"'), '"say ""hi"""');
  eq('csv: formula defused', csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  eq('csv: negative number kept', csvCell('-19.99'), '-19.99');
}

// ---------------------------------------------------------------- provider monitoring
{
  const up = { ok: true, message: 'ok', latencyMs: 300 };
  eq('monitor: healthy probe is up', combineStatus(up, { started: 10, failedToStart: 0 }).status, 'up');
  eq('monitor: failed probe is down', combineStatus({ ok: false, message: 'bad key', latencyMs: 100 }, { started: 0, failedToStart: 0 }).status, 'down');
  eq('monitor: slow probe is degraded', combineStatus({ ok: true, message: 'ok', latencyMs: 6000 }, { started: 0, failedToStart: 0 }).status, 'degraded');
  eq('monitor: most checkouts failing is down', combineStatus(up, { started: 4, failedToStart: 3 }).status, 'down');
  eq('monitor: some checkouts failing is degraded', combineStatus(up, { started: 10, failedToStart: 2 }).status, 'degraded');
  eq('monitor: one failure is not an incident', combineStatus(up, { started: 2, failedToStart: 1 }).status, 'up');
  eq('monitor: manual rail stays manual', combineStatus({ ok: null, message: 'manual', latencyMs: null }, { started: 3, failedToStart: 0 }).status, 'manual');

  const at = '2026-11-16T00:00:00Z';
  const r = (status: 'up' | 'down' | 'degraded') => ({ status, message: '', latencyMs: null, checkedAt: at });
  eq('monitor: alert when going down', alertTransitions({ stripe: r('up') }, { stripe: r('down') }).length, 1);
  eq('monitor: alert when recovering', alertTransitions({ stripe: r('down') }, { stripe: r('up') })[0]?.to, 'up');
  eq('monitor: no alert while still down', alertTransitions({ stripe: r('down') }, { stripe: r('down') }).length, 0);
  eq('monitor: no alert for degraded', alertTransitions({ stripe: r('up') }, { stripe: r('degraded') }).length, 0);
  eq('monitor: alerts on by default', parseMonitor({}).alerts, true);
  eq('monitor: bad status read as down', parseMonitor({ results: { x: { status: 'weird' } } }).results.x.status, 'down');
}

// ---------------------------------------------------------------- notification retries
{
  const t0 = 1_000_000;
  eq('notify: success is sent', afterSend(1, { ok: true }, t0).status, 'sent');
  eq('notify: permanent failure fails at once', afterSend(1, { ok: false, permanent: true, error: 'x' }, t0).status, 'failed');
  const first = afterSend(1, { ok: false, permanent: false, error: 'x' }, t0);
  eq('notify: temporary failure retries', first.status, 'retrying');
  eq('notify: first retry after 1 min', first.nextAttemptAt?.getTime(), t0 + 60_000);
  eq('notify: second retry after 5 min', afterSend(2, { ok: false, permanent: false, error: 'x' }, t0).nextAttemptAt?.getTime(), t0 + 300_000);
  eq('notify: gives up after the last attempt', afterSend(NOTIFY_MAX_ATTEMPTS, { ok: false, permanent: false, error: 'x' }, t0).status, 'failed');
  eq('notify: 6 attempts in all', NOTIFY_MAX_ATTEMPTS, 6);
  eq('notify: longer retry-after wins', afterSend(1, { ok: false, permanent: false, error: 'x', retryAfterMs: 120_000 }, t0).nextAttemptAt?.getTime(), t0 + 120_000);
  eq('notify: retry-after capped at 1 h', afterSend(1, { ok: false, permanent: false, error: 'x', retryAfterMs: 99_000_000 }, t0).nextAttemptAt?.getTime(), t0 + 3_600_000);
  eq('notify: telegram 200 ok', telegramOutcome(200, 'OK').ok, true);
  const tg = (code: number) => { const o = telegramOutcome(code, 'e'); return o.ok ? 'ok' : o.permanent ? 'permanent' : 'temporary'; };
  eq('notify: telegram 429 temporary', tg(429), 'temporary');
  eq('notify: telegram 502 temporary', tg(502), 'temporary');
  eq('notify: telegram network error temporary', tg(0), 'temporary');
  eq('notify: telegram 403 (blocked) permanent', tg(403), 'permanent');
  eq('notify: telegram 400 (bad chat) permanent', tg(400), 'permanent');
  eq('notify: telegram retry_after kept', (telegramOutcome(429, 'slow', 30) as { retryAfterMs?: number }).retryAfterMs, 30_000);
  eq('notify: smtp 550 permanent', (smtpOutcome(550, 'no user') as { permanent: boolean }).permanent, true);
  eq('notify: smtp 421 temporary', (smtpOutcome(421, 'busy') as { permanent: boolean }).permanent, false);
  eq('notify: smtp no code temporary', (smtpOutcome(undefined, 'ECONNRESET') as { permanent: boolean }).permanent, false);
  eq('notify: dedupe ignores address case', dedupeHash('k', 'email', 'A@B.com'), dedupeHash('k', 'email', 'a@b.com'));
  check('notify: dedupe differs by channel', dedupeHash('k', 'email', 'x') !== dedupeHash('k', 'telegram', 'x'));
  check('notify: dedupe differs by key', dedupeHash('k1', 'email', 'x') !== dedupeHash('k2', 'email', 'x'));
  eq('notify: same bucket within window', timeBucket(600_000, 600_000), timeBucket(600_000, 1_199_999));
  check('notify: next bucket after window', timeBucket(600_000, 600_000) !== timeBucket(600_000, 1_200_000));
}

// ---------------------------------------------------------------- API docs match the code
{
  const root = join(__dirname, '..', 'src', 'app', 'api', 'v1');
  const routes = new Set<string>();
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (entry.name === 'route.ts') {
        const route = relative(root, dir).split(/[\\/]/).join('/');
        for (const m of readFileSync(p, 'utf8').matchAll(/export async function (GET|POST|PUT|PATCH|DELETE)\b/g)) routes.add(`${m[1]} ${route}`);
      }
    }
  };
  walk(root);
  const documented = new Set(API_SECTIONS.flatMap((sec) => sec.endpoints.map((e) => `${e.method} ${e.route}`)));
  const undocumented = [...routes].filter((r) => !documented.has(r));
  const phantom = [...documented].filter((r) => !routes.has(r));
  check('api docs: every endpoint is documented', undocumented.length === 0, undocumented.join(', '));
  check('api docs: no documented endpoint is missing', phantom.length === 0, phantom.join(', '));
  check('api docs: found the routes', routes.size >= 18, String(routes.size));
  const ids = API_SECTIONS.flatMap((sec) => sec.endpoints.map((e) => e.id));
  check('api docs: anchors are unique', new Set(ids).size === ids.length);
  for (const sec of API_SECTIONS) {
    for (const e of sec.endpoints) {
      const pathParams = [...e.path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
      const routeParams = [...e.route.matchAll(/\[(\w+)\]/g)].map((m) => m[1]);
      check(`api docs: ${e.id} path matches its route`, pathParams.join() === routeParams.join(), `${e.path} vs ${e.route}`);
      const missing = pathParams.filter((p) => !e.params?.some((x) => x.in === 'path' && x.name === p));
      check(`api docs: ${e.id} describes its path parameters`, missing.length === 0, missing.join());
    }
  }
  const webhookSrc = readFileSync(join(__dirname, '..', 'src', 'lib', 'webhooks.ts'), 'utf8');
  const listed = (webhookSrc.match(/WEBHOOK_EVENTS = \[([^\]]*)\]/)?.[1] ?? '').match(/'[^']+'/g)?.map((x) => x.slice(1, -1)) ?? [];
  eq('api docs: webhook events match', WEBHOOK_EVENT_DOCS.map((w) => w.event).join(), listed.join());
  for (const ev of listed) {
    check(`api docs: ${ev} is actually sent`, new RegExp(`'${ev.replace('.', '\\.')}'`).test(
      ['src/lib/orders.ts', 'src/app/dashboard/orders/actions.ts', 'src/app/api/cron/renewals/route.ts', 'src/lib/orbit/engine.ts', 'src/lib/orbit/payments.ts', 'src/lib/orbit/refunds.ts']
        .map((p) => readFileSync(join(__dirname, '..', p), 'utf8')).join('\n'),
    ));
  }
}

// ---------------------------------------------------------------- wrong amounts
{
  check('amounts: half to one and a half times is near', nearAmount(100n, 50n) && nearAmount(100n, 150n) && !nearAmount(100n, 49n) && !nearAmount(100n, 151n) && !nearAmount(0n, 0n));
  check('amounts: 1% short of 25.0413 USDT, rounded up', leastAccepted(25_041_300n, 100) === 24_790_887n);
  check('amounts: nothing accepted short by default', leastAccepted(25_041_300n, 0) === 25_041_300n);
  eq('amounts: inside the rule pays', settleAmount({ target: 1000n, before: 0n, sent: 990n, bps: 100 }), 'pay');
  eq('amounts: one unit outside it is a part', settleAmount({ target: 1000n, before: 0n, sent: 989n, bps: 100 }), 'part');
  eq('amounts: parts add up', settleAmount({ target: 1000n, before: 600n, sent: 400n, bps: 0 }), 'pay');
  check('amounts: what one more transaction must carry', stillNeeded(1000n, 600n, 0) === 400n);
  check('amounts: never less than one unit', stillNeeded(1000n, 1200n, 0) === 1n);
  check('amounts: overpaid only past half a percent', overpaidBy(1000n, 1005n) === 0n && overpaidBy(1000n, 1006n) === 6n);
  const split = splitCents(2500, [800n, 1000n, 700n]);
  check('amounts: order value split by amount, adding up exactly', split.join() === '800,1000,700' && splitCents(1000, [1n, 1n, 1n]).reduce((a, b) => a + b, 0) === 1000, split.join());
}

// ---------------------------------------------------------------- report
console.log(`\n${passed} checks passed`);
if (failures.length > 0) {
  console.log(`${failures.length} FAILED:\n`);
  for (const failure of failures) console.log(`  - ${failure}`);
  process.exit(1);
}
console.log('all green\n');
