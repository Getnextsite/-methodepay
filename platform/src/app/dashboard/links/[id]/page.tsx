import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import QRCode from 'qrcode';
import { requireTenant } from '@/lib/tenancy';
import { prisma } from '@/lib/db';
import { formatMoney } from '@/lib/money';
import { prettyMethod } from '@/lib/notifier';
import { methodName } from '@/lib/labels';
import { storeOrigin } from '@/lib/domains/origin';
import { allowedOnLink, LINK_STATUS_LABEL, linkStatus, linkUrl } from '@/lib/payment-links';
import { loadMerchantContext } from '@/lib/gateway/context';
import { resolveMethods } from '@/lib/gateway/resolve';
import { takesPayments } from '@/lib/receiving';
import { Banner, PageHeader, Section, StatusBadge } from '@/components/ui';
import { CopyButton } from '@/components/copy-button';
import { archiveLinkAction, restoreLinkAction } from '../actions';

export const metadata: Metadata = { title: 'Payment link' };
export const dynamic = 'force-dynamic';

const day = (d: Date) => d.toLocaleDateString('en', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });

export default async function LinkPage(
  props: { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string }> }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const { account, role } = await requireTenant();
  const link = await prisma.paymentLink.findFirst({ where: { id: params.id, accountId: account.id }, include: { product: true } });
  if (!link) notFound();

  const orders = await prisma.order.findMany({ where: { productId: link.productId }, orderBy: { createdAt: 'desc' }, take: 50 });
  const paidCount = await prisma.order.count({ where: { productId: link.productId, status: 'PAID' } });
  const status = linkStatus(link, paidCount);
  const url = linkUrl((await storeOrigin(account.id)).origin, link.token);
  const qr = await QRCode.toDataURL(url, { margin: 1, width: 220 });
  const open = takesPayments(account);
  const ways = open ? allowedOnLink(resolveMethods(await loadMerchantContext(account.id), link.product), link).length : 0;
  const canEdit = role === 'OWNER' || role === 'ADMIN';
  const metadata = link.metadata && typeof link.metadata === 'object' && Object.keys(link.metadata).length ? JSON.stringify(link.metadata, null, 2) : null;

  const details: [string, React.ReactNode][] = [
    ['Status', !open && status === 'active' ? 'Preview' : LINK_STATUS_LABEL[status]],
    ['Customer', link.customerEmail ? `${link.customerName ? `${link.customerName} · ` : ''}${link.customerEmail}` : 'Anyone with the link'],
    ['Methods', link.methods.length ? link.methods.map(methodName).join(', ') : 'Every method you have switched on'],
    ['Use', link.singleUse ? 'One payment, then it closes' : `Reusable · ${paidCount}${link.maxUses ? ` of ${link.maxUses}` : ''} paid so far`],
    ['Expires', link.expiresAt ? `${day(link.expiresAt)} (end of day, UTC)` : 'Never'],
    ['Your reference', link.externalId ?? '—'],
    ['Return URL', link.backUrl ?? '—'],
    ['Created', day(link.createdAt)],
  ];

  return (
    <>
      <p className="mb-3 text-[13px]">
        <Link href="/dashboard/links" className="text-ink-400 hover:text-white">
          ← Payment links
        </Link>
      </p>
      <PageHeader
        title={link.title}
        description={`${formatMoney(link.amountCents, link.currency)}${link.description ? ` · ${link.description}` : ''}`}
        action={
          canEdit ? (
            <form action={status === 'archived' ? restoreLinkAction : archiveLinkAction}>
              <input type="hidden" name="id" value={link.id} />
              <button type="submit" className="btn-ghost">
                {status === 'archived' ? 'Reopen link' : 'Archive link'}
              </button>
            </form>
          ) : undefined
        }
      />

      {searchParams.created && ways > 0 ? <Banner tone="good">Payment link created. Copy it below and send it to your customer.</Banner> : null}
      {open && ways === 0 ? (
        <Banner tone="warn">
          <strong>None of this link’s payment methods is ready yet,</strong> so nobody can pay on it. Finish their setup, or check that your plan includes them.{' '}
          <Link href="/dashboard/methods" className="font-semibold underline">
            Open payment methods
          </Link>
        </Banner>
      ) : null}
      {open ? null : (
        <Banner tone="warn">
          <strong>{searchParams.created ? 'Your link is ready as a preview.' : 'This link is a preview.'}</strong> Open it to see what your customer will see. Nobody can pay on it yet.{' '}
          <Link href="/dashboard/billing" className="font-semibold underline">
            Choose a plan to start receiving money
          </Link>
        </Banner>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          <Section title="Share">
            <div className="flex flex-wrap items-center gap-5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={qr} alt="QR code for this payment link" width={132} height={132} className="rounded-xl border border-ink-600 bg-[#fff] p-1.5" />
              <div className="min-w-0 flex-1 space-y-3">
                <div className="flex items-center gap-2">
                  <code className="min-w-0 flex-1 truncate rounded-lg border border-ink-600 bg-ink-900 px-3 py-2 text-[12.5px] text-white">{url}</code>
                  <CopyButton value={url} label="Copy link" />
                </div>
                <div className="flex flex-wrap gap-2 text-[13px]">
                  <a className="btn-ghost !py-1.5 !text-xs" href={url} target="_blank" rel="noreferrer">
                    Open checkout
                  </a>
                  <a
                    className="btn-ghost !py-1.5 !text-xs"
                    href={`https://wa.me/?text=${encodeURIComponent(`${link.title} — ${formatMoney(link.amountCents, link.currency)}: ${url}`)}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Share on WhatsApp
                  </a>
                  {link.customerEmail ? (
                    <a
                      className="btn-ghost !py-1.5 !text-xs"
                      href={`mailto:${link.customerEmail}?subject=${encodeURIComponent(link.title)}&body=${encodeURIComponent(`You can pay ${formatMoney(link.amountCents, link.currency)} here: ${url}`)}`}
                    >
                      Email the customer
                    </a>
                  ) : null}
                </div>
              </div>
            </div>
          </Section>

          <Section title="Payments on this link">
            {orders.length === 0 ? (
              <p className="py-4 text-sm text-ink-400">Nobody has opened a checkout from this link yet.</p>
            ) : (
              <div className="-mx-5 -my-5 overflow-x-auto">
                <table className="w-full min-w-[560px]">
                  <thead className="border-b border-ink-600/70">
                    <tr>
                      <th scope="col" className="table-head">Order</th>
                      <th scope="col" className="table-head">Customer</th>
                      <th scope="col" className="table-head">Method</th>
                      <th scope="col" className="table-head">Status</th>
                      <th scope="col" className="table-head">Placed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink-600/50">
                    {orders.map((o) => (
                      <tr key={o.id} className="transition hover:bg-ink-900">
                        <td className="table-cell">
                          <Link href={`/dashboard/orders/${o.id}`} className="font-medium text-white hover:underline">
                            {o.ref}
                          </Link>
                        </td>
                        <td className="table-cell text-ink-200">{o.buyerEmail}</td>
                        <td className="table-cell text-xs text-ink-300">{o.paymentMethod ? prettyMethod(o.paymentMethod) : '—'}</td>
                        <td className="table-cell">
                          <StatusBadge status={o.status} />
                        </td>
                        <td className="table-cell text-xs text-ink-400">{o.createdAt.toISOString().slice(0, 16).replace('T', ' ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>
        </div>

        <Section title="Details">
          <dl className="space-y-3 text-sm">
            {details.map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs text-ink-400">{k}</dt>
                <dd className="mt-0.5 break-words text-white">{v}</dd>
              </div>
            ))}
            {metadata ? (
              <div>
                <dt className="text-xs text-ink-400">Metadata</dt>
                <dd className="mt-1">
                  <pre className="overflow-x-auto rounded-lg border border-ink-600 bg-ink-900 p-2.5 text-[11.5px] text-ink-200">{metadata}</pre>
                </dd>
              </div>
            ) : null}
          </dl>
        </Section>
      </div>
    </>
  );
}
