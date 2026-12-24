import { orderedName } from '@/lib/items';
import { requireTenant } from '@/lib/tenancy';
import { prisma } from '@/lib/db';
import { formatMoney } from '@/lib/money';
import { escapeHtml } from '@/lib/notifier';
import { countryName, methodName } from '@/lib/labels';
import { trackingUrl } from '@/lib/shipping';

export const dynamic = 'force-dynamic';

/** Audit entries for the store's own eyes: they do not belong in a file sent to a bank. */
const INTERNAL = new Set(['note', 'risk_flagged', 'buyer_blocked', 'gift_card_revealed', 'recovery_sent']);

const EVENT_LABEL: Record<string, string> = {
  created: 'Order placed',
  email_verified: 'Buyer confirmed their email address with a code',
  method_selected: 'Payment method chosen',
  payment_claimed: 'Buyer reported payment',
  paid: 'Payment confirmed',
  shipped: 'Shipped',
  refunded: 'Refunded',
  cancelled: 'Cancelled',
  dispute_opened: 'Dispute opened',
  dispute_closed: 'Dispute closed',
};

const when = (d: Date | null | undefined) => (d ? `${d.toISOString().slice(0, 19).replace('T', ' ')} UTC` : '');

type Row = [label: string, value: string | null | undefined];

function table(title: string, rows: Row[]): string {
  const kept = rows.filter(([, v]) => v);
  if (!kept.length) return '';
  const body = kept
    .map(([k, v]) => `<tr><th scope="row">${escapeHtml(k)}</th><td>${escapeHtml(v!).replace(/\n/g, '<br>')}</td></tr>`)
    .join('');
  return `<h2>${escapeHtml(title)}</h2><table>${body}</table>`;
}

/**
 * One printable page with the facts about an order, to attach when answering
 * a dispute. It only states what was recorded at the time, and says so where
 * something was not.
 */
export async function GET(_request: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { account } = await requireTenant();
  const order = await prisma.order.findFirst({
    where: { id: params.id, accountId: account.id },
    include: {
      product: true,
      events: { orderBy: { createdAt: 'asc' } },
      confirmation: {
        include: {
          fields: { orderBy: { createdAt: 'asc' } },
          files: { where: { submission: { gt: 0 } }, orderBy: { createdAt: 'asc' } },
        },
      },
    },
  });
  if (!order) return new Response('Not found', { status: 404 });

  const [settings, earlier] = await Promise.all([
    prisma.notificationSettings.findUnique({
      where: { accountId: account.id },
      select: { storeName: true, supportEmail: true },
    }),
    prisma.order.findMany({
      where: {
        accountId: account.id,
        buyerEmail: order.buyerEmail,
        status: 'PAID',
        createdAt: { lt: order.createdAt },
        events: { none: { type: 'dispute_opened' } },
      },
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: { ref: true, createdAt: true, amountCents: true, currency: true, buyerIp: true, deviceHash: true },
    }),
  ]);

  const meta = (order.meta && typeof order.meta === 'object' ? order.meta : {}) as Record<string, any>;
  const ipCountry = typeof meta.risk?.ipCountry === 'string' ? (meta.risk.ipCountry as string) : null;
  const address = [
    order.buyerAddress1,
    order.buyerAddress2,
    [order.buyerPostalCode, order.buyerCity].filter(Boolean).join(' '),
    order.buyerState,
    order.buyerCountry ? countryName(order.buyerCountry) : null,
  ]
    .filter(Boolean)
    .join('\n');
  const paidAt = order.events.find((e) => e.type === 'paid')?.createdAt;
  const c = order.confirmation;
  const fields = c?.fields.filter((f) => f.submission === c.submission) ?? [];
  const files = c?.files.filter((f) => f.submission === c.submission) ?? [];
  const store = settings?.storeName || account.name;

  const matches = (o: (typeof earlier)[number]) =>
    [
      order.buyerIp && o.buyerIp === order.buyerIp ? 'same IP address' : '',
      order.deviceHash && o.deviceHash === order.deviceHash ? 'same device' : '',
    ]
      .filter(Boolean)
      .join(', ');

  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Evidence ${escapeHtml(order.ref)}</title>
<style>
body{font:13px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#14181f;background:#fff;max-width:820px;margin:32px auto;padding:0 16px}
h1{font-size:21px;margin:0 0 2px}h2{font-size:14px;margin:24px 0 6px;break-after:avoid}p{margin:4px 0}.muted{color:#5b6472}
table{width:100%;border-collapse:collapse}tr{break-inside:avoid}
th,td{text-align:left;vertical-align:top;padding:6px 8px;border-bottom:1px solid #e1e5ea;overflow-wrap:anywhere}th{width:34%;font-weight:600;color:#3b4452}
@media print{body{margin:0;max-width:none}.hint{display:none}}
</style></head><body>
<p class="hint muted">Print this page (Ctrl+P) and choose “Save as PDF” to attach it to your dispute reply.</p>
<h1>Order evidence: ${escapeHtml(order.ref)}</h1>
<p class="muted">${escapeHtml(store)}${settings?.supportEmail ? ` · ${escapeHtml(settings.supportEmail)}` : ''} · generated ${when(new Date())}</p>
${table('Order', [
  ['Product or service', orderedName(order, order.product.name)],
  ['Description', order.product.description?.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 600)],
  ['Total', formatMoney(order.amountCents, order.currency)],
  ['Placed', when(order.createdAt)],
  ['Payment method', order.paymentMethod ? methodName(order.paymentMethod) : null],
  ['Paid', when(paidAt)],
  ['Transaction ID', order.txid],
  ['Reference given by the buyer', order.paymentReference],
  ['Payment ID', order.paymentId],
])}
${table('Buyer, as entered at checkout', [
  ['Name', order.buyerName],
  ['Email', order.buyerEmail],
  ['Phone', order.buyerPhone],
  ['Company', order.buyerCompany],
  ['Address', address],
  ['Note from the buyer', order.buyerNote],
])}
${table('Connection used to place the order', [
  ['IP address', order.buyerIp ?? 'Not recorded'],
  ['Country of that IP address', ipCountry ? countryName(ipCountry) : null],
  ['Browser', order.buyerUserAgent ?? 'Not recorded'],
  ['Device identifier', order.deviceHash],
])}
${table('Delivery', [
  ['Delivery email sent', when(order.deliveredAt)],
  ['Shipped', when(order.shippedAt)],
  ['Carrier', order.trackingCarrier],
  ['Tracking number', order.trackingNumber],
  ['Tracking page', trackingUrl(order.trackingCarrier, order.trackingNumber)],
  ['Access until', when(order.serviceExpiresAt)],
])}
${table('Payment details the buyer submitted', [
  ['Submitted', when(c?.submittedAt)],
  ...fields.map((f): Row => [f.label, f.value]),
  ...files.map((f): Row => [
    `File: ${f.name}`,
    `${f.contentType}, ${f.size} bytes, received ${when(f.createdAt)}\nSHA-256 ${f.sha256}`,
  ]),
])}
${files.length ? '<p class="muted">The files themselves are on the confirmation page in the dashboard; attach them separately.</p>' : ''}
${table(
  'Earlier paid orders from this email, with no dispute recorded',
  earlier.map((o): Row => [o.ref, [when(o.createdAt), formatMoney(o.amountCents, o.currency), matches(o)].filter(Boolean).join(' · ')]),
)}
${table(
  'Timeline',
  order.events
    .filter((e) => !INTERNAL.has(e.type))
    .map((e): Row => [when(e.createdAt), [EVENT_LABEL[e.type] ?? e.type.replace(/_/g, ' '), e.note].filter(Boolean).join('. ')]),
)}
<p class="muted" style="margin-top:24px">Recorded by MethodePay as each event happened. Contains personal data: share it only with the bank or payment provider handling this dispute.</p>
</body></html>`;

  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
