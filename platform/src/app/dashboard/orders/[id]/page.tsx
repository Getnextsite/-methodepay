import { orderItemOf, orderedName } from '@/lib/items';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { requireTenant } from '@/lib/tenancy';
import { prisma } from '@/lib/db';
import { formatMoney } from '@/lib/money';
import { orderBumpOf } from '@/lib/offers';
import { storedCheck } from '@/lib/chain/reconcile';
import { cryptoPaymentOf } from '@/lib/orbit/api';
import { prettyMethod } from '@/lib/notifier';
import { CARRIERS, trackingUrl } from '@/lib/shipping';
import { Banner, Field, PageHeader, Section, StatusBadge } from '@/components/ui';
import { RiskBadge } from '@/components/risk-badge';
import { countryName } from '@/lib/labels';
import type { RiskReason } from '@/lib/fraud/score';
import { checkRefundRules } from '@/lib/fraud/assess';
import { disputeState } from '@/lib/disputes';
import { blockBuyerAction } from '../../fraud/actions';
import { ActionForm, SubmitButton } from '@/components/action-form';
import {
  addNoteAction,
  cancelAction,
  checkChainAction,
  cryptoRefundAction,
  disputeAction,
  markPaidAction,
  recordClaimAction,
  refundAction,
  revealGiftCardAction,
  shipAction,
} from '../actions';

export const metadata: Metadata = { title: 'Order' };

/** The refund's transaction, so MethodePay can check it went back to the buyer. */
function RefundTxFields({ coin, network, optional = false }: { coin: string; network: string; optional?: boolean }) {
  return (
    <>
      <Field
        label={`Refund transaction ID${optional ? ' (optional)' : ''}`}
        htmlFor={optional ? 'refundTxid' : 'partTxid'}
        hint={`The ${coin} you sent back on ${network}.${optional ? ' With it, MethodePay checks the refund on the blockchain before marking the order refunded.' : ''}`}
      >
        <input id={optional ? 'refundTxid' : 'partTxid'} name="txid" required={!optional} className="input font-mono" autoComplete="off" />
      </Field>
      <Field
        label="Sent to"
        htmlFor={optional ? 'refundTo' : 'partTo'}
        hint="The buyer's address. If they paid from an exchange, refund to an address they give you, not the one the money came from."
      >
        <input id={optional ? 'refundTo' : 'partTo'} name="to" required={!optional} className="input font-mono" autoComplete="off" />
      </Field>
    </>
  );
}

export default async function OrderPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { account } = await requireTenant();

  const order = await prisma.order.findFirst({
    where: { id: params.id, accountId: account.id },
    include: {
      product: true,
      events: { orderBy: { createdAt: 'desc' } },
      renewalOf: { select: { id: true, ref: true } },
    },
  });
  if (!order) notFound();

  const bump = orderBumpOf(order.meta);
  const item = orderItemOf(order.meta);
  const subtotal = order.amountCents + order.discountCents - order.shippingCents - (bump?.amountCents ?? 0);
  const tracking = trackingUrl(order.trackingCarrier, order.trackingNumber);
  const customFields = readCustomFields(order.meta);
  const chain = storedCheck(order.meta);
  const cryptoRail = ['crypto', 'bc_paypal', 'bc_cashapp', 'finchpay_btc'].includes(order.paymentMethod ?? '');
  const risk = readRisk(order.meta);
  // A refund of a checked crypto payment can be checked too.
  const crypto = cryptoRail && (order.status === 'PAID' || order.status === 'REFUNDED') ? await cryptoPaymentOf(order.id) : null;
  const refundable = crypto?.network && crypto.amount_received ? crypto : null;
  const refundBlocks = order.status === 'PAID' ? await checkRefundRules(order) : [];
  const dispute = disputeState(order.events);
  const disputeOpen = Boolean(dispute && !dispute.closedAt);
  const settled = order.status === 'PAID' || order.status === 'REFUNDED';
  const openStatus = order.status === 'PENDING' || order.status === 'AWAITING_VERIFICATION';

  return (
    <>
      <PageHeader
        title={order.ref}
        description={`${orderedName(order, order.product.name)} · placed ${order.createdAt.toISOString().slice(0, 16).replace('T', ' ')}`}
        action={<StatusBadge status={order.status} />}
      />

      {order.riskLevel === 'high' && openStatus ? (
        <Banner tone="warn">
          This order was flagged as high risk. Check the reasons on the right before you confirm the payment or deliver anything.
        </Banner>
      ) : null}

      {disputeOpen ? (
        <Banner tone="warn">
          The buyer disputed this payment: {dispute!.note.replace(/[.\s]+$/, '')}. Open the evidence file from the Dispute box, then reply where the
          dispute was raised.
        </Banner>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
        <div className="space-y-6">
          <Section title="Amount">
            <dl className="space-y-2 text-sm">
              {item && item.quantity > 1 ? <Row label="Price each" value={`${formatMoney(item.unitCents, order.currency)} × ${item.quantity}`} /> : null}
              <Row label="Subtotal" value={formatMoney(subtotal, order.currency)} />
              {bump ? (
                <Row label={`Order bump: ${bump.title}`} value={`+ ${formatMoney(bump.amountCents, order.currency)}`} />
              ) : null}
              {order.discountCents > 0 ? (
                <Row
                  label={`Discount${order.couponCode ? ` (${order.couponCode})` : ''}`}
                  value={`− ${formatMoney(order.discountCents, order.currency)}`}
                />
              ) : null}
              {order.shippingCents > 0 ? (
                <Row label="Shipping" value={formatMoney(order.shippingCents, order.currency)} />
              ) : null}
              <div className="flex items-center justify-between border-t border-ink-600/70 pt-2.5">
                <dt className="text-sm font-semibold text-white">Total</dt>
                <dd className="text-base font-semibold tabular-nums text-mint">
                  {formatMoney(order.amountCents, order.currency)}
                </dd>
              </div>
            </dl>
          </Section>

          <Section title="Buyer">
            <dl className="space-y-2 text-sm">
              <Row label="Name" value={order.buyerName} />
              <Row label="Email" value={order.buyerEmail} />
              {order.buyerPhone ? <Row label="Phone" value={order.buyerPhone} /> : null}
              {order.buyerCountry ? <Row label="Country" value={order.buyerCountry} /> : null}
              {order.buyerCompany ? <Row label="Company" value={order.buyerCompany} /> : null}
              {formatAddress(order) ? <Row label="Address" value={formatAddress(order)!} /> : null}
              {order.buyerNote ? <Row label="Note" value={order.buyerNote} /> : null}
              {Object.entries(customFields).map(([key, value]) => (
                <Row key={key} label={key} value={value} />
              ))}
            </dl>
          </Section>

          <Section title="Payment">
            <dl className="space-y-2 text-sm">
              <Row
                label="Method"
                value={order.paymentMethod ? prettyMethod(order.paymentMethod) : 'Not chosen'}
              />
              {order.paymentReference ? (
                <Row label="Buyer reference" value={order.paymentReference} mono />
              ) : null}
              {order.txid ? <Row label="Transaction ID" value={order.txid} mono /> : null}
              {order.serviceExpiresAt ? (
                <Row label="Access until" value={order.serviceExpiresAt.toISOString().slice(0, 10)} />
              ) : null}
              {order.renewalOf ? (
                <div className="flex items-center justify-between">
                  <dt className="text-ink-300">Renews</dt>
                  <dd>
                    <Link
                      href={`/dashboard/orders/${order.renewalOf.id}`}
                      className="text-mint hover:underline"
                    >
                      {order.renewalOf.ref}
                    </Link>
                  </dd>
                </div>
              ) : null}
              {order.deliveredAt ? (
                <Row label="Delivered" value={order.deliveredAt.toISOString().slice(0, 16).replace('T', ' ')} />
              ) : null}
            </dl>

            {order.giftCardCodeEnc ? (
              <div className="mt-5 rounded-xl border border-amber-400/30 bg-amber-400/5 p-4">
                <p className="text-sm font-semibold text-amber-100">Gift-card code submitted</p>
                <p className="mt-1 text-xs text-amber-200/80">
                  Encrypted at rest. Revealing it is recorded in the audit trail below, and the code
                  is erased when you mark the order paid. Verify it yourself in Amazon — MethodePay
                  does not check balances or redeem codes.
                </p>
                <ActionForm action={revealGiftCardAction} className="mt-3.5 space-y-3">
                  <input type="hidden" name="id" value={order.id} />
                  <SubmitButton variant="ghost">Reveal the code</SubmitButton>
                </ActionForm>
              </div>
            ) : null}
          </Section>

          {order.product.requiresShipping ? (
            <Section title="Shipping" description={order.shippedAt ? 'Already marked as shipped.' : undefined}>
              {tracking ? (
                <p className="mb-4 text-sm text-ink-200">
                  {order.trackingNumber} ·{' '}
                  <a href={tracking} target="_blank" rel="noreferrer" className="text-mint hover:underline">
                    track it
                  </a>
                </p>
              ) : null}
              <ActionForm action={shipAction}>
                <input type="hidden" name="id" value={order.id} />
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Carrier" htmlFor="carrier">
                    <select
                      id="carrier"
                      name="carrier"
                      defaultValue={order.trackingCarrier ?? ''}
                      className="input"
                    >
                      <option value="">Select…</option>
                      {CARRIERS.map((c) => (
                        <option key={c.value} value={c.value}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Tracking number" htmlFor="trackingNumber">
                    <input
                      id="trackingNumber"
                      name="trackingNumber"
                      defaultValue={order.trackingNumber ?? ''}
                      className="input"
                    />
                  </Field>
                </div>
                <SubmitButton variant="ghost">
                  {order.shippedAt ? 'Update tracking' : 'Mark as shipped'}
                </SubmitButton>
              </ActionForm>
            </Section>
          ) : null}

          <Section
            title="Audit trail"
            description="Who decided what, when, and on what evidence. This is what defends a chargeback."
          >
            <ol className="space-y-3.5">
              {order.events.map((event) => (
                <li key={event.id} className="border-l-2 border-ink-600 pl-3.5">
                  <p className="text-sm text-ink-100">
                    <span className="font-medium text-white">{humanEvent(event.type)}</span>
                    {event.note ? ` — ${event.note}` : ''}
                  </p>
                  <p className="mt-0.5 text-xs text-ink-400">
                    {event.actor} · {event.createdAt.toISOString().slice(0, 16).replace('T', ' ')}
                  </p>
                </li>
              ))}
            </ol>
          </Section>
        </div>

        <div className="space-y-6">
          {order.riskLevel ? (
            <Section title="Fraud screening" description="Scored at checkout from your own store history.">
              <div className="flex items-center gap-2">
                <RiskBadge level={order.riskLevel} score={order.riskScore} />
              </div>
              {risk.reasons.length ? (
                <ul className="mt-3 space-y-1.5 text-sm">
                  {risk.reasons.map((r, i) => (
                    <li key={i} className="flex gap-2.5">
                      <span className={`w-9 shrink-0 text-right font-mono text-xs ${r.points < 0 ? 'text-mint' : 'text-amber-200'}`}>
                        {r.points > 0 ? '+' : ''}
                        {r.points}
                      </span>
                      <span className="text-ink-200">{r.label}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-sm text-ink-300">Nothing unusual.</p>
              )}
              <p className="mt-3 text-xs text-ink-400">
                {order.buyerIp ? `IP ${order.buyerIp}` : 'IP not recorded'}
                {risk.ipCountry ? ` · connected from ${countryName(risk.ipCountry)}` : ''}
              </p>
              <ActionForm action={blockBuyerAction} className="mt-4">
                <input type="hidden" name="orderId" value={order.id} />
                <SubmitButton
                  variant="danger"
                  className="!px-2.5 !py-1.5 !text-xs"
                  confirm="Refuse future checkouts from this email, phone number and IP address?"
                >
                  Block this buyer
                </SubmitButton>
              </ActionForm>
            </Section>
          ) : null}

          {cryptoRail && order.paymentReference ? (
            <Section
              title="Blockchain check"
              description="Looks the buyer's transaction ID up on the blockchain."
            >
              {chain ? (
                <div className="mb-3.5 space-y-1 text-sm">
                  <p className={chain.status === 'verified' ? 'text-mint' : chain.status === 'pending' ? 'text-amber-300' : 'text-ink-100'}>
                    {chain.message}
                  </p>
                  <p className="text-xs text-ink-400">
                    Checked {chain.checkedAt.slice(0, 16).replace('T', ' ')}
                    {chain.explorerUrl ? (
                      <>
                        {' · '}
                        <a href={chain.explorerUrl} target="_blank" rel="noreferrer" className="text-mint hover:underline">
                          View on explorer
                        </a>
                      </>
                    ) : null}
                  </p>
                </div>
              ) : (
                <p className="mb-3.5 text-sm text-ink-300">Not checked yet.</p>
              )}
              {order.status !== 'PAID' && order.status !== 'REFUNDED' ? (
                <ActionForm action={checkChainAction}>
                  <input type="hidden" name="id" value={order.id} />
                  <SubmitButton variant="ghost">Check on the blockchain now</SubmitButton>
                </ActionForm>
              ) : null}
            </Section>
          ) : null}

          <Section title="Invoice">
            <a href={`/o/${order.nonce}/invoice`} target="_blank" rel="noreferrer" className="text-sm font-medium text-mint hover:underline">
              Open the {order.status === 'PAID' ? 'receipt' : 'invoice'} ↗
            </a>
          </Section>

          {order.status !== 'PAID' && order.status !== 'REFUNDED' ? (
            <Section
              title="Confirm this payment"
              description="Marks it paid, starts any access period, takes stock and emails the buyer their delivery."
            >
              <ActionForm action={markPaidAction}>
                <input type="hidden" name="id" value={order.id} />
                <Field label="Transaction ID" htmlFor="txid" hint="Optional: TXID, MTCN, bank memo.">
                  <input id="txid" name="txid" className="input" defaultValue={order.paymentReference ?? ''} />
                </Field>
                <Field label="What did you verify?" htmlFor="note" hint="Recorded against the order for good.">
                  <textarea
                    id="note"
                    name="note"
                    rows={2}
                    className="input"
                    placeholder="Saw 120 USDT land in the TRC20 wallet at 14:02."
                  />
                </Field>
                <SubmitButton confirm="Mark this order paid and deliver it to the buyer?">
                  Mark paid and deliver
                </SubmitButton>
              </ActionForm>
            </Section>
          ) : null}

          {order.status === 'PENDING' ? (
            <Section
              title="Buyer says they paid"
              description="Use this when they told you by phone or DM rather than through the checkout."
            >
              <ActionForm action={recordClaimAction}>
                <input type="hidden" name="id" value={order.id} />
                <Field label="Their reference" htmlFor="reference">
                  <input id="reference" name="reference" className="input" />
                </Field>
                <SubmitButton variant="ghost">Move to awaiting verification</SubmitButton>
              </ActionForm>
            </Section>
          ) : null}

          <Section title="Add a note">
            <ActionForm action={addNoteAction}>
              <input type="hidden" name="id" value={order.id} />
              <textarea
                name="note"
                rows={3}
                className="input"
                placeholder="Called the buyer, waiting on their bank."
                aria-label="Note"
              />
              <SubmitButton variant="ghost">Add note</SubmitButton>
            </ActionForm>
          </Section>

          {order.status === 'PAID' ? (
            <Section
              title="Refund"
              description="Records the refund and tells the buyer. Move the money in your processor or wallet — we never hold it."
            >
              <ActionForm action={refundAction}>
                <input type="hidden" name="id" value={order.id} />
                <Field label="Reason" htmlFor="reason" hint="Included in the email to the buyer.">
                  <input id="reason" name="reason" className="input" />
                </Field>
                {refundable ? <RefundTxFields coin={refundable.coin!} network={refundable.network_name!} optional /> : null}
                {refundBlocks.length ? (
                  <div className="rounded-xl border border-amber-400/30 bg-amber-400/5 p-3.5 text-sm text-amber-100">
                    <p>{refundBlocks.join(' ')}</p>
                    <label className="mt-2.5 flex items-center gap-2.5">
                      <input type="checkbox" name="override" className="h-4 w-4 accent-mint" />
                      Refund despite the rules
                    </label>
                  </div>
                ) : null}
                <SubmitButton variant="danger" confirm="Mark this order refunded and email the buyer?">
                  Mark refunded
                </SubmitButton>
              </ActionForm>
            </Section>
          ) : null}

          {refundable && (order.status === 'REFUNDED' || order.status === 'PAID') ? (
            <Section
              title={order.status === 'PAID' ? 'Record part of a refund' : 'Add the refund transaction'}
              description={
                order.status === 'PAID'
                  ? `For money sent back while the order stays paid, such as what a buyer sent too much. MethodePay checks the transaction on the blockchain and adds it to your crypto ledger; it never sends money itself.${refundable.over_by ? ` This buyer sent ${refundable.over_by} ${refundable.coin} too much.` : ''}`
                  : 'Once you have sent the money back, give the transaction: MethodePay checks it on the blockchain and adds it to your crypto ledger.'
              }
            >
              {refundable.refunds.length ? (
                <ul className="mb-4 space-y-1.5 text-sm">
                  {refundable.refunds.map((r) => (
                    <li key={r.txid} className="text-ink-200">
                      {r.amount} {refundable.coin} to <span className="font-mono text-xs">{r.to}</span> ·{' '}
                      <a className="underline" href={r.explorer_url ?? '#'} target="_blank" rel="noreferrer">
                        See the transaction
                      </a>
                    </li>
                  ))}
                </ul>
              ) : null}
              <ActionForm action={cryptoRefundAction}>
                <input type="hidden" name="id" value={order.id} />
                <RefundTxFields coin={refundable.coin!} network={refundable.network_name!} />
                <SubmitButton variant="ghost">Check and record</SubmitButton>
              </ActionForm>
            </Section>
          ) : null}

          {settled ? (
            <Section
              title="Dispute"
              description="If the buyer opens a chargeback or claim, the evidence file gathers what this order recorded."
            >
              <a
                href={`/dashboard/orders/${order.id}/evidence`}
                target="_blank"
                rel="noreferrer"
                className="text-sm font-medium text-mint hover:underline"
              >
                Open the evidence file ↗
              </a>
              {dispute?.closedAt ? <p className="mt-3 text-sm text-ink-300">Last dispute closed. {dispute.outcome}</p> : null}
              <ActionForm action={disputeAction} className="mt-4 space-y-3">
                <input type="hidden" name="id" value={order.id} />
                <input type="hidden" name="intent" value={disputeOpen ? 'close' : 'open'} />
                <input
                  // A new box per state, so the claim is not left in as the outcome.
                  key={disputeOpen ? 'close' : 'open'}
                  name="note"
                  required
                  maxLength={1000}
                  className="input"
                  aria-label={disputeOpen ? 'How it ended' : 'What the buyer claims'}
                  placeholder={disputeOpen ? 'How it ended, e.g. won or lost' : 'e.g. PayPal claim: item not received'}
                />
                <SubmitButton variant="ghost">{disputeOpen ? 'Close the dispute' : 'Record a dispute'}</SubmitButton>
              </ActionForm>
            </Section>
          ) : null}

          {order.status === 'PENDING' || order.status === 'AWAITING_VERIFICATION' ? (
            <Section title="Cancel">
              <ActionForm action={cancelAction}>
                <input type="hidden" name="id" value={order.id} />
                <SubmitButton variant="danger" confirm="Cancel this order?">
                  Cancel order
                </SubmitButton>
              </ActionForm>
            </Section>
          ) : null}
        </div>
      </div>
    </>
  );
}

function Row({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <dt className="shrink-0 text-ink-300">{label}</dt>
      <dd className={`text-right text-ink-100 ${mono ? 'break-all font-mono text-xs' : ''}`}>{value}</dd>
    </div>
  );
}

function formatAddress(order: {
  buyerAddress1: string | null;
  buyerAddress2: string | null;
  buyerCity: string | null;
  buyerState: string | null;
  buyerPostalCode: string | null;
  buyerCountry: string | null;
}): string | null {
  const parts = [
    order.buyerAddress1,
    order.buyerAddress2,
    order.buyerCity,
    order.buyerState,
    order.buyerPostalCode,
    order.buyerCountry,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : null;
}

function readCustomFields(meta: unknown): Record<string, string> {
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return {};
  const fields = (meta as Record<string, unknown>).customFields;
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return {};
  return Object.fromEntries(
    Object.entries(fields as Record<string, unknown>)
      .filter(([, v]) => typeof v === 'string' && v)
      .map(([k, v]) => [k, String(v)]),
  );
}

function humanEvent(type: string): string {
  const map: Record<string, string> = {
    created: 'Order created',
    method_selected: 'Payment method chosen',
    payment_claimed: 'Buyer reported payment',
    paid: 'Payment confirmed',
    refunded: 'Refunded',
    cancelled: 'Cancelled',
    shipped: 'Shipped',
    note: 'Note',
    gift_card_revealed: 'Gift-card code viewed',
    webhook_received: 'Provider webhook',
    chain_check: 'Blockchain check',
    recovery_sent: 'Recovery email sent',
    risk_flagged: 'Fraud flag',
    buyer_blocked: 'Buyer blocked',
    email_verified: 'Email confirmed',
    dispute_opened: 'Dispute opened',
    dispute_closed: 'Dispute closed',
  };
  return map[type] ?? type.replace(/_/g, ' ');
}

function readRisk(meta: unknown): { reasons: RiskReason[]; ipCountry: string | null } {
  const risk = (meta as Record<string, unknown> | null)?.risk as Record<string, unknown> | undefined;
  return {
    reasons: Array.isArray(risk?.reasons) ? (risk!.reasons as RiskReason[]) : [],
    ipCountry: typeof risk?.ipCountry === 'string' ? risk.ipCountry : null,
  };
}
