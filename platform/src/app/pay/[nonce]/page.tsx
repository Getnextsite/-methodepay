import { orderedName } from '@/lib/items';
import { notFound, redirect } from 'next/navigation';
import type { Metadata } from 'next';
import QRCode from 'qrcode';
import { prisma } from '@/lib/db';
import { loadMerchantContext } from '@/lib/gateway/context';
import { onlyThisStore, originHere } from '@/lib/domains/origin';
import { readConfig } from '@/lib/gateway/config';
import { methodDefinition } from '@/lib/gateway/registry';
import { initiateAlchemyPay } from '@/lib/gateway/providers/onramp';
import { fillPlaceholders } from '@/lib/gateway/initiate';
import { formatMoney, fromCents, minorUnits } from '@/lib/money';
import { byNetworkOrder, coinAmount, coinInfo, firstPerNetwork, networkInfo } from '@/lib/crypto-catalog';
import { quotePrices } from '@/lib/crypto-quote';
import { autoVerifiable } from '@/lib/chain/networks';
import { parseChainVerify } from '@/lib/chain/settings';
import { cleanHtml } from '@/lib/html';
import { safeHref } from '@/lib/safe-href';
import { watchable } from '@/lib/orbit/engine';
import { CryptoPicker, type PickerCoin } from '@/components/checkout/crypto-picker';
import { AdTracking } from '@/components/checkout/ad-tracking';
import { CheckoutShell, Card, MerchantHeader, PolicyFooter } from '@/components/checkout/shell';
import { CopyField } from '@/components/checkout/copy-field';
import { ConfirmationForm } from '@/components/checkout/confirmation-form';
import { OrderSummary } from '@/components/checkout/order-summary';
import { checkOrderOnChainWithin, dueForCheck } from '@/lib/chain/reconcile';
import { env } from '@/lib/env';
import { resolveConfirm } from '@/lib/confirm-channels';
import { confirmationFor, storageConfigured } from '@/lib/confirmation/service';
import { parseDefinition, CHANNELS } from '@/lib/confirmation/profile';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Complete your payment', robots: { index: false } };

export default async function PayPage(props: { params: Promise<{ nonce: string }> }) {
  const params = await props.params;
  const order = await prisma.order.findUnique({
    where: { nonce: params.nonce },
    include: { product: true },
  });
  if (!order) notFound();
  await onlyThisStore(order.accountId);
  const home = await originHere(order.accountId);

  // A reported crypto payment may have confirmed since: look before rendering.
  if (dueForCheck(order)) {
    await checkOrderOnChainWithin(order.id, 6000);
    const fresh = await prisma.order.findUnique({ where: { id: order.id }, select: { status: true } });
    if (fresh?.status === 'PAID') redirect(`/o/${order.nonce}`);
  }

  // A settled order has nothing left to do here.
  if (order.status === 'PAID' || order.status === 'REFUNDED') redirect(`/o/${order.nonce}`);

  const ctx = await loadMerchantContext(order.accountId);
  const storeName = ctx.notifications.storeName || ctx.account.name;
  const methodKey = order.paymentMethod ?? '';
  const def = methodDefinition(methodKey);
  const row = ctx.methods.find((m) => m.key === methodKey) ?? null;
  const config = readConfig(row, methodKey);
  const manual =
    methodKey.startsWith('manual_')
      ? ctx.manualMethods.find((m) => m.slot === Number(methodKey.slice(7))) ?? null
      : null;

  const label = manual?.name || row?.label?.trim() || def?.defaultLabel || 'Payment';
  const amount = formatMoney(order.amountCents, order.currency);

  const verify = parseChainVerify(ctx.notifications.chainVerify);

  // The confirmation rules this payment started with, copied when it began.
  const confirmation = await confirmationFor(order);
  const paymentId = (await prisma.order.findUnique({ where: { id: order.id }, select: { paymentId: true } }))?.paymentId ?? order.ref;
  const cdef = confirmation ? parseDefinition(confirmation.definition) : null;
  const template =
    cdef?.messageTemplate ||
    ctx.notifications.confirmMessage ||
    'Hi, I have paid. My Payment ID is {payment_id} (order {order_ref}), {amount} {currency}. Please verify and activate it.';
  let confirmMessage = fillPlaceholders(template.split('{payment_id}').join(paymentId), order, order.product);
  if (!confirmMessage.includes(paymentId)) confirmMessage += `\nPayment ID: ${paymentId}`;
  // Where each channel goes. A channel with nowhere to send it is left out.
  const links = cdef
    ? resolveConfirm({
        channels: { txid: false, whatsapp: cdef.channels.whatsapp !== 'off', email: cdef.channels.email !== 'off', emailTo: parseEmailTo(ctx.notifications.confirmChannels) },
        whatsappNumber: ctx.notifications.confirmWhatsapp,
        supportEmail: ctx.notifications.supportEmail,
        message: confirmMessage,
        subject: `Payment confirmation · Payment ID ${paymentId}`,
      })
    : null;
  const telegramUrl = cdef && cdef.channels.telegram !== 'off' && ctx.notifications.confirmTelegram
    ? `https://t.me/${ctx.notifications.confirmTelegram.replace(/^@/, '')}`
    : null;
  const channelLinks: Partial<Record<(typeof CHANNELS)[number], { url: string; requirement: 'optional' | 'required'; qr?: string | null }>> = {};
  if (cdef && links?.whatsappUrl) channelLinks.whatsapp = { url: links.whatsappUrl, requirement: cdef.channels.whatsapp as 'optional' | 'required', qr: await qrDataUrl(links.whatsappUrl) };
  if (cdef && links?.emailUrl) channelLinks.email = { url: links.emailUrl, requirement: cdef.channels.email as 'optional' | 'required' };
  if (cdef && telegramUrl) channelLinks.telegram = { url: telegramUrl, requirement: cdef.channels.telegram as 'optional' | 'required' };

  return (
    <CheckoutShell profile={ctx.profile} width="post">
      <MerchantHeader profile={ctx.profile} storeName={storeName} />

      <div className="mp-split mp-split--post">
        <div className="mp-stack">
          <Card>
            <p style={caps}>Order {order.ref}</p>
            <h1 style={{ margin: '8px 0 0', fontSize: 23, letterSpacing: '-0.015em' }}>
              Pay {amount} with {label.replace(/^pay (with |via )?/i, '')}
            </h1>
            <p style={{ margin: '7px 0 0', fontSize: 13.5, color: 'var(--mp-text-muted)' }}>
              {orderedName(order, order.product.name)}
            </p>

            <div
              style={{
                marginTop: 18,
                paddingTop: 18,
                borderTop: '1px solid var(--mp-border)',
              }}
            >
              <Instructions
                methodKey={methodKey}
                config={config}
                order={order}
                manual={manual}
                wallets={ctx.wallets}
                origin={env.checkoutUrl}
                home={home}
                ctx={ctx}
              />
            </div>
          </Card>

          {confirmation && cdef ? (
            <Card>
              <ConfirmationForm
                nonce={order.nonce}
                paymentId={paymentId}
                orderRef={order.ref}
                status={confirmation.status}
                rule={cdef.rule}
                instructions={cdef.instructions}
                fields={cdef.fields}
                channels={channelLinks}
                channelsOpened={confirmation.channelsOpened}
                infoRequest={confirmation.infoRequest}
                decisionNote={confirmation.status === 'REJECTED' ? confirmation.decisionNote : null}
                upload={storageConfigured() ? cdef.upload : 'off'}
                watched={methodKey === 'crypto' && verify.enabled && verify.watch && ctx.wallets.some((w) => watchable(w.coin, w.network))}
              />
            </Card>
          ) : null}
        </div>

        <OrderSummary order={order} product={order.product} methodLabel={label}>
          <Card>
            <CopyField label="Payment ID" value={paymentId} />
            <p style={{ margin: '8px 0 0', fontSize: 12, color: 'var(--mp-text-muted)' }}>Order {order.ref}</p>
            <p style={{ margin: '12px 0 0', fontSize: 12, lineHeight: 1.6, color: 'var(--mp-text-faint)' }}>
              Keep this page. You can come back to it any time at{' '}
              <span style={{ color: 'var(--mp-text-muted)', wordBreak: 'break-all' }}>
                {home}/pay/{order.nonce}
              </span>
            </p>
          </Card>
        </OrderSummary>
      </div>

      <PolicyFooter
        profile={ctx.profile}
        storeName={storeName}
        supportEmail={ctx.notifications.supportEmail}
      />
      <AdTracking account={ctx.account} name="order" id={order.ref} amountCents={order.amountCents} currency={order.currency} product={order.product} />
    </CheckoutShell>
  );
}

// ---------------------------------------------------------------- per rail

type InstructionProps = {
  methodKey: string;
  config: Record<string, string | number | boolean | undefined>;
  order: { amountCents: number; currency: string; ref: string; nonce: string; giftCardCodeEnc: string | null };
  manual: { name: string; instructions: string | null; videoUrl: string | null; buttonLabel: string | null; buttonUrl: string | null } | null;
  wallets: { id: string; coin: string; network: string; address: string; qrImageUrl: string | null; preferredNetwork: boolean }[];
  origin: string;
  home: string;
  ctx: Awaited<ReturnType<typeof loadMerchantContext>>;
};

async function Instructions(props: InstructionProps) {
  const { methodKey, config, order, manual, wallets } = props;

  if (manual) {
    return (
      <>
        {manual.instructions ? <Html html={manual.instructions} /> : null}
        {manual.buttonUrl ? (
          <ExternalButton href={manual.buttonUrl} label={manual.buttonLabel || `Open ${manual.name}`} />
        ) : null}
        {manual.videoUrl ? <VideoEmbed url={manual.videoUrl} /> : null}
      </>
    );
  }

  switch (methodKey) {
    case 'crypto':
      return <CryptoInstructions order={order} wallets={wallets} config={config} verify={parseChainVerify(props.ctx.notifications.chainVerify)} />;

    case 'bank_transfer':
      return (
        <>
          <Steps
            steps={[
              'Open your banking app and start a transfer.',
              'Use the details below exactly as written.',
              `Put the reference ${referencePrefix(config)}${order.ref} in the memo — without it the payment cannot be matched to your order.`,
            ]}
          />
          <CopyField label="Account holder" value={String(config.holderName ?? '')} mono={false} />
          <CopyField label="IBAN / account number" value={String(config.iban ?? '')} />
          {config.swift ? <CopyField label="SWIFT / BIC" value={String(config.swift)} /> : null}
          {config.bankName ? (
            <CopyField label="Bank" value={String(config.bankName)} mono={false} />
          ) : null}
          <CopyField label="Transfer reference" value={`${referencePrefix(config)}${order.ref}`} />
          <CopyField label="Amount" value={fromCents(order.amountCents, order.currency)} />
          {config.instructions ? <Html html={String(config.instructions)} /> : null}
        </>
      );

    case 'western_union':
      return (
        <>
          <Steps
            steps={[
              'Go to a Western Union agent, or use their app.',
              'Send to the receiver below, exactly as spelled.',
              'Come back here and submit the MTCN from your receipt.',
            ]}
          />
          <CopyField
            label="Receiver name"
            value={`${config.firstName ?? ''} ${config.lastName ?? ''}`.trim()}
            mono={false}
          />
          <CopyField
            label="Receiver location"
            value={[config.city, config.country].filter(Boolean).join(', ')}
            mono={false}
          />
          <CopyField label="Amount" value={fromCents(order.amountCents, order.currency)} />
          {config.instructions ? <Html html={String(config.instructions)} /> : null}
        </>
      );

    case 'paypal_ff':
      return (
        <>
          {config.instructions ? <Html html={String(config.instructions)} /> : null}
          {config.buttonUrl ? (
            <ExternalButton
              href={safeHref(String(config.buttonUrl)) ?? '#'}
              label={String(config.buttonLabel ?? 'Pay on PayPal')}
            />
          ) : null}
          <CopyField label="Amount to send" value={fromCents(order.amountCents, order.currency)} />
          <Note>
            Paste your PayPal transaction ID below once you have sent it. The seller checks it by
            hand before your order is activated.
          </Note>
        </>
      );

    case 'bc_paypal':
    case 'bc_cashapp': {
      // Guided "buy crypto in your app, send it to us" flow, as in the plugin:
      // the buyer never needs a card we accept, only PayPal or Cash App.
      const app = methodKey === 'bc_paypal' ? 'PayPal' : 'Cash App';
      const coin = String(config.coin ?? 'BTC');
      const network = String(config.network ?? 'Bitcoin');
      const address = String(config.wallet ?? '');
      const amount = `${fromCents(order.amountCents, order.currency)} ${order.currency}`;
      const qr = await qrDataUrl(address);
      return (
        <>
          <div className="mp-panel mp-panel--primary" style={{ marginBottom: 14 }}>
            <p className="mp-fine" style={{ textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: 700 }}>
              Amount to send
            </p>
            <p style={{ margin: '4px 0 0', fontSize: 19, fontWeight: 700 }}>
              {amount}{' '}
              <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--mp-text-muted)' }}>
                worth of {coin}
              </span>
            </p>
          </div>
          <Steps
            steps={[
              `Buy ${coin} in ${app}: open ${app} and buy about ${amount} worth of ${coin}. Add a little extra for the network fee.`,
              `Send it to our wallet: choose Send / Withdraw in ${app}, select the ${network} network, then scan the QR or paste the address below.`,
              'Confirm below so we can verify the payment and activate your order.',
            ]}
          />
          {config.videoUrl ? <VideoEmbed url={String(config.videoUrl)} /> : null}
          {config.instructions ? <Html html={String(config.instructions)} /> : null}
          {qr ? <Qr src={qr} alt={`${coin} wallet QR code: scan to pay`} /> : null}
          <CopyField label={`${coin} address (${network} network)`} value={address} />
          <Note>
            Networks matter. Sending {coin} on the wrong network loses the funds, and nobody can
            recover them — not the seller, not us.
          </Note>
        </>
      );
    }

    case 'amazon_giftcard':
      return (
        <>
          <Steps
            steps={[
              `Buy an Amazon eGift Card for ${fromCents(order.amountCents, order.currency)}.`,
              'Send it to yourself so you receive the 16-character code.',
              order.giftCardCodeEnc
                ? 'Your code has been submitted — the seller is verifying it.'
                : 'Submit the code to the seller.',
            ]}
          />
          {config.purchaseUrl ? (
            <ExternalButton
              href={safeHref(String(config.purchaseUrl)) ?? '#'}
              label={String(config.buttonLabel ?? 'Buy the gift card')}
            />
          ) : null}
          {config.instructions ? <Html html={String(config.instructions)} /> : null}
          {order.giftCardCodeEnc ? (
            <Note>
              Your code is stored encrypted and reviewed by hand. The seller does not check balances
              automatically, so allow a little time. Your order activates once they confirm it.
            </Note>
          ) : (
            <Note>
              Return to the checkout and submit the code with your order, or send it to the seller
              using the contact options below.
            </Note>
          )}
        </>
      );

    case 'alchemypay': {
      // Rebuilt rather than stored: the signature is time-sensitive, so a
      // buyer who reloads this page tomorrow needs a fresh one.
      const result = initiateAlchemyPay({
        order: order as never,
        product: { name: '' } as never,
        ctx: props.ctx,
        method: null,
        manual: null,
        config,
        origin: props.origin,
        home: props.home,
      });
      if (result.kind !== 'iframe') {
        return <Note>This payment method is temporarily unavailable. Please pick another.</Note>;
      }
      return (
        <>
          <Note>
            Pay by card, bank transfer or local wallet below. You stay on this page the whole time.
          </Note>
          <iframe
            src={result.url}
            title="Alchemy Pay"
            style={{
              width: '100%',
              height: result.height ?? 760,
              marginTop: 14,
              border: '1px solid var(--mp-border)',
              borderRadius: 'var(--mp-radius-sm)',
              background: '#fff',
            }}
            allow="accelerometer; camera; payment; microphone"
          />
        </>
      );
    }

    default:
      return (
        <Note>
          Follow the seller instructions to send {fromCents(order.amountCents, order.currency)}, then
          confirm below with your payment reference.
        </Note>
      );
  }
}

async function CryptoInstructions({
  order,
  wallets,
  config,
  verify,
}: {
  verify: { enabled: boolean; watch: boolean };
  order: { amountCents: number; currency: string; nonce: string };
  wallets: InstructionProps['wallets'];
  config: InstructionProps['config'];
}) {
  if (wallets.length === 0) {
    return <Note>This store has no wallet addresses set up yet. Please contact the seller.</Note>;
  }

  // Group the merchant's wallets by coin, keeping the order they chose.
  const groups = new Map<string, InstructionProps['wallets']>();
  for (const w of wallets) {
    const symbol = w.coin.trim().toUpperCase();
    groups.set(symbol, [...(groups.get(symbol) ?? []), w]);
  }

  // One price request for every coin, with a short timeout: a slow price
  // feed must not hold up the payment page.
  const prices = await quotePrices([...groups.keys()], order.currency);
  const fiatDecimals = minorUnits(order.currency) === 1 ? 0 : 2;

  // Server-rendered QR codes: no client library, no layout shift.
  const coins: PickerCoin[] = await Promise.all(
    [...groups.entries()].map(async ([symbol, unordered]) => {
      const rows = byNetworkOrder(symbol, firstPerNetwork(symbol, unordered));
      const info = coinInfo(symbol);
      const price = prices[symbol];
      const amount =
        price && info ? coinAmount(order.amountCents, fiatDecimals, price, info.decimals) : null;
      return {
        symbol,
        name: info?.name ?? symbol,
        color: info?.color ?? '#64748b',
        glyph: info?.glyph ?? symbol.slice(0, 1),
        networks: await Promise.all(
          rows.map(async (w) => {
            const net = networkInfo(symbol, w.network);
            return {
              walletId: w.id,
              id: w.network,
              label: net?.label ?? (w.network || symbol),
              hint: net?.hint ?? '',
              address: w.address,
              qr: w.qrImageUrl ?? (await qrDataUrl(w.address)),
              amount,
              autoVerified: autoVerifiable(symbol, w.network),
              watched: verify.enabled && verify.watch && watchable(symbol, w.network),
            };
          }),
        ),
      };
    }),
  );

  const minutes = Number(config.timerMinutes ?? 15);
  const anyQuote = coins.some((c) => c.networks[0]?.amount);
  return (
    <CryptoPicker
      nonce={order.nonce}
      coins={coins}
      fiatAmount={formatMoney(order.amountCents, order.currency)}
      quoteExpiresAt={anyQuote && minutes > 0 ? Date.now() + minutes * 60_000 : null}
      instructionsHtml={config.instructions ? cleanHtml(String(config.instructions)) : null}
    />
  );
}

// ---------------------------------------------------------------- helpers

async function qrDataUrl(value: string): Promise<string | null> {
  if (!value) return null;
  try {
    return await QRCode.toDataURL(value, {
      margin: 1,
      width: 200,
      errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#ffffff' },
    });
  } catch {
    // A missing QR is a cosmetic loss; the address is still copyable.
    return null;
  }
}

function Qr({ src, alt }: { src: string; alt: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- generated data URL
    <img
      src={src}
      alt={alt}
      width={160}
      height={160}
      style={{
        display: 'block',
        margin: '14px auto 0',
        borderRadius: 8,
        background: '#fff',
        padding: 6,
      }}
    />
  );
}

function Steps({ steps }: { steps: string[] }) {
  return (
    <ol style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: 10 }}>
      {steps.map((step, index) => (
        <li key={index} style={{ display: 'flex', gap: 10, fontSize: 13.5, lineHeight: 1.6 }}>
          <span
            aria-hidden
            style={{
              flexShrink: 0,
              width: 21,
              height: 21,
              display: 'grid',
              placeItems: 'center',
              borderRadius: 999,
              fontSize: 11,
              fontWeight: 700,
              background: 'var(--mp-primary)',
              color: 'var(--mp-primary-contrast)',
            }}
          >
            {index + 1}
          </span>
          <span>{step}</span>
        </li>
      ))}
    </ol>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <p
      style={{
        margin: '14px 0 0',
        padding: 12,
        borderRadius: 'var(--mp-radius-sm)',
        border: '1px solid var(--mp-border)',
        fontSize: 12.5,
        lineHeight: 1.65,
        color: 'var(--mp-text-muted)',
      }}
    >
      {children}
    </p>
  );
}

function Html({ html }: { html: string }) {
  return (
    <div
      style={{ marginTop: 12, fontSize: 13.5, lineHeight: 1.7, color: 'var(--mp-text-muted)' }}
      // Merchant-authored instructions for their own checkout.
      dangerouslySetInnerHTML={{ __html: cleanHtml(html) }}
    />
  );
}

function ExternalButton({ href: raw, label }: { href: string; label: string }) {
  const href = safeHref(raw);
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      style={{
        display: 'block',
        marginTop: 14,
        padding: '13px 18px',
        textAlign: 'center',
        fontSize: 14.5,
        fontWeight: 700,
        textDecoration: 'none',
        color: 'var(--mp-primary-contrast)',
        background: 'var(--mp-primary)',
        borderRadius: 'var(--mp-radius-sm)',
      }}
    >
      {label}
    </a>
  );
}

function VideoEmbed({ url }: { url: string }) {
  const video = toEmbed(url);
  if (!video) return null;

  if (video.type === 'link') {
    return <ExternalButton href={video.url} label="Watch the video tutorial" />;
  }

  return (
    <div style={{ marginTop: 14 }}>
      <p className="mp-fine" style={{ marginBottom: 6, textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: 700 }}>
        Video tutorial
      </p>
      <div style={{ aspectRatio: '16 / 9' }}>
        {video.type === 'file' ? (
          <video
            src={video.url}
            controls
            preload="metadata"
            playsInline
            style={{ width: '100%', height: '100%', border: '1px solid var(--mp-border)', borderRadius: 'var(--mp-radius-sm)', background: '#000' }}
          />
        ) : (
          <iframe
            src={video.url}
            title="Video tutorial: how to pay"
            loading="lazy"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; picture-in-picture"
            allowFullScreen
            style={{ width: '100%', height: '100%', border: '1px solid var(--mp-border)', borderRadius: 'var(--mp-radius-sm)' }}
          />
        )}
      </div>
    </div>
  );
}

/**
 * Turn any reasonable video URL into something playable. Merchants paste
 * watch links, share links, Shorts and live URLs, and all of them should
 * work; a strict pattern here is why a valid link shows no video.
 */
function toEmbed(raw: string): { type: 'iframe' | 'file' | 'link'; url: string } | null {
  const url = raw.trim();
  if (!url) return null;

  const youtube =
    /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/|v\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/i.exec(url);
  if (youtube) return { type: 'iframe', url: `https://www.youtube-nocookie.com/embed/${youtube[1]}?rel=0` };

  const vimeo = /vimeo\.com\/(?:video\/|channels\/[^/]+\/|groups\/[^/]+\/videos\/)?([0-9]+)/i.exec(url);
  if (vimeo) return { type: 'iframe', url: `https://player.vimeo.com/video/${vimeo[1]}` };

  const dailymotion = /dailymotion\.com\/video\/([A-Za-z0-9]+)/i.exec(url);
  if (dailymotion) return { type: 'iframe', url: `https://www.dailymotion.com/embed/video/${dailymotion[1]}` };

  if (!/^https:\/\//i.test(url)) return null;
  if (/\.(mp4|webm|ogg|mov)(\?.*)?$/i.test(url)) return { type: 'file', url };
  return { type: 'link', url };
}

function referencePrefix(config: InstructionProps['config']): string {
  return String(config.referencePrefix ?? '');
}



const caps: React.CSSProperties = {
  margin: 0,
  fontSize: 11,
  fontWeight: 700,
  letterSpacing: '.07em',
  textTransform: 'uppercase',
  color: 'var(--mp-text-faint)',
};

/** The inbox the store set for email confirmations, if any. */
function parseEmailTo(raw: unknown): string {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return typeof o.emailTo === 'string' ? o.emailTo.trim().slice(0, 190) : '';
}
