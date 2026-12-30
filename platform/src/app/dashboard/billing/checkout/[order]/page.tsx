import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import QRCode from 'qrcode';
import { AutoRefresh } from '@/components/checkout/auto-refresh';
import { Banner, CopyBox, PageHeader, Section } from '@/components/ui';
import { PLANS } from '@/lib/entitlements';
import { prisma } from '@/lib/db';
import { formatMoney } from '@/lib/money';
import { planMessage, planOrder, planOrdersWhere, planPaymentWays } from '@/lib/plan-store';
import { ForbiddenError, assertRole, requireTenant } from '@/lib/tenancy';

export const metadata: Metadata = { title: 'Your plan order' };
export const dynamic = 'force-dynamic';

export default async function PlanOrderPage(props: { params: Promise<{ order: string }> }) {
  const { order: id } = await props.params;
  const tenant = await requireTenant();
  try {
    assertRole(tenant, 'OWNER');
  } catch (error) {
    if (error instanceof ForbiddenError) notFound();
    throw error;
  }
  const { account } = tenant;
  // Orders sit in the store that sells the plans, so they are looked up by the store they are for.
  const order = await prisma.order.findFirst({ where: { ...planOrdersWhere(account.id), id } });
  const plan = order ? (await planOrder(order.id))?.plan : null;
  if (!order || !plan) notFound();

  const label = `${PLANS[plan.tier].label}, 1 ${plan.interval}`;
  const amount = formatMoney(order.amountCents, order.currency);

  if (order.status === 'PAID') {
    const sub = await prisma.billingSubscription.findUnique({ where: { accountId: account.id }, select: { currentPeriodEnd: true } });
    return (
      <>
        <PageHeader title="Your plan is active" description={`Order ${order.ref}, ${label}, ${amount}.`} />
        <Section>
          <p className="text-sm text-ink-200">
            We confirmed your payment. Your checkout takes payments{sub?.currentPeriodEnd ? ` until ${sub.currentPeriodEnd.toISOString().slice(0, 10)}` : ''}.
          </p>
          <Link href="/dashboard/links" className="btn-primary mt-5 inline-flex">
            See your payment links
          </Link>
        </Section>
      </>
    );
  }

  if (order.status !== 'PENDING' && order.status !== 'AWAITING_VERIFICATION') {
    return (
      <>
        <PageHeader title={order.status === 'REFUNDED' ? 'This order was refunded' : 'This order is closed'} description={`Order ${order.ref}, ${label}, ${amount}.`} />
        <Link href="/dashboard/billing" className="btn-primary inline-flex">
          Choose a plan
        </Link>
      </>
    );
  }

  const { whatsapp } = await planPaymentWays(order.amountCents);
  const message = planMessage(order, plan, account);
  const url = whatsapp ? `https://wa.me/${whatsapp}?text=${encodeURIComponent(message)}` : null;
  const qr = url ? await QRCode.toDataURL(url, { margin: 1, width: 336, errorCorrectionLevel: 'M' }).catch(() => null) : null;

  return (
    <>
      <AutoRefresh seconds={20} />
      <PageHeader title="Send your order on WhatsApp" description={`Order ${order.ref}, ${label}, ${amount}. It is waiting for your payment.`} />
      {url ? (
        <div className="grid items-start gap-6 lg:grid-cols-[1.15fr_1fr]">
          <Section title="Your message">
            <pre className="mb-5 whitespace-pre-wrap break-words rounded-xl border border-ink-600 bg-ink-950 p-4 font-sans text-sm text-ink-200">{message}</pre>
            <a href={url} target="_blank" rel="noreferrer" className="btn-primary w-full justify-center">
              Open WhatsApp
            </a>
            <p className="mt-3 text-xs text-ink-400">Only pay using the details you get from +{whatsapp}.</p>
          </Section>
          <div className="space-y-6">
            {qr ? (
              <div className="hidden lg:block">
                <Section title="On a computer?" description="Scan this with your phone to open the same chat.">
                  {/* eslint-disable-next-line @next/next/no-img-element -- inline data URL */}
                  <img src={qr} alt="QR code that opens the WhatsApp chat" width={168} height={168} className="rounded-lg bg-[#fff] p-2" />
                </Section>
              </div>
            ) : null}
            <Section title="What happens next">
              <p className="text-sm text-ink-200">We reply with how to pay. Once your payment is confirmed, your plan starts and this page changes by itself. You can close it and come back from Plan & billing.</p>
              <div className="mt-4">
                <CopyBox label="Order number" value={order.ref} />
              </div>
            </Section>
          </div>
        </div>
      ) : (
        <Banner tone="warn">WhatsApp is not available right now. Go back to Plan & billing to pay another way.</Banner>
      )}
    </>
  );
}
