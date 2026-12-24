import { orderedName } from '@/lib/items';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { requireTenant } from '@/lib/tenancy';
import { prisma } from '@/lib/db';
import { formatMoney } from '@/lib/money';
import { OPEN, startReview } from '@/lib/confirmation/service';
import { parseDefinition } from '@/lib/confirmation/profile';
import { prettyMethod } from '@/lib/notifier';
import { Banner, Field, PageHeader, Section } from '@/components/ui';
import { ActionForm, SubmitButton } from '@/components/action-form';
import { approveAction, rejectAction, requestInfoAction } from '../actions';
import { ConfirmationBadge } from '../badge';

export const metadata: Metadata = { title: 'Review confirmation' };
export const dynamic = 'force-dynamic';

export default async function ConfirmationPage(
  props: { params: Promise<{ id: string }>; searchParams: Promise<{ done?: string }> }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const { account, user, role } = await requireTenant();
  const found = await prisma.paymentConfirmation.findFirst({ where: { id: params.id, accountId: account.id }, select: { id: true } });
  if (!found) notFound();
  if (role !== 'STAFF') await startReview(found.id, account.id, user.email);

  const c = await prisma.paymentConfirmation.findUniqueOrThrow({
    where: { id: found.id },
    include: {
      profileVersion: { select: { version: true } },
      fields: { orderBy: [{ submission: 'desc' }, { createdAt: 'asc' }] },
      files: { where: { submission: { gt: 0 } }, orderBy: { createdAt: 'asc' } },
      order: { include: { product: { select: { name: true } }, events: { orderBy: { createdAt: 'desc' }, take: 40 } } },
    },
  });
  const o = c.order;
  const def = parseDefinition(c.definition);
  const submissions = Array.from(new Set([...c.fields, ...c.files].map((f) => f.submission))).sort((a, b) => b - a);
  const reused = o.events.filter((e) => e.type === 'risk_flagged' && /reference|receipt/.test(e.note ?? ''));
  const open = OPEN.includes(c.status);
  const canDecide = open && role !== 'STAFF';

  return (
    <>
      <PageHeader
        title={`Payment ${o.paymentId ?? o.ref}`}
        description={`${orderedName(o, o.product.name)} · ${formatMoney(o.amountCents, o.currency)} · ${prettyMethod(o.paymentMethod ?? '')}`}
        action={
          <div className="flex gap-2">
            <Link href={`/dashboard/orders/${o.id}`} className="btn-ghost">
              View order
            </Link>
            <Link href="/dashboard/confirmations" className="btn-ghost">
              All confirmations
            </Link>
          </div>
        }
      />

      {searchParams.done === 'approved' ? (
        <div className="mb-6">
          <Banner tone="good">Approved. The order is marked paid and delivered to the buyer.</Banner>
        </div>
      ) : null}
      {reused.length ? (
        <div className="mb-6">
          <Banner tone="warn">{reused.map((e) => e.note).join(' ')} Check it carefully before approving.</Banner>
        </div>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <div className="space-y-6">
          <Section title="Evidence">
            <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs text-ink-400">Confirmation status</dt>
                <dd className="mt-1"><ConfirmationBadge status={c.status} /></dd>
              </div>
              <div>
                <dt className="text-xs text-ink-400">Payment status</dt>
                <dd className="mt-1 text-ink-100">{o.status.replace('_', ' ').toLowerCase()}</dd>
              </div>
              <div>
                <dt className="text-xs text-ink-400">Channels opened</dt>
                <dd className="mt-1 text-ink-100">{c.channelsOpened.length ? c.channelsOpened.join(', ') : 'None'}</dd>
                <dd className="text-xs text-ink-400">Opening a channel does not prove a message was sent. Check your inbox for the Payment ID.</dd>
              </div>
              <div>
                <dt className="text-xs text-ink-400">Rules</dt>
                <dd className="mt-1 text-ink-100">
                  {c.profileVersion ? `Version ${c.profileVersion.version}` : 'Store defaults'} · {def.rule === 'all' ? 'all required' : 'any one'}
                </dd>
              </div>
            </dl>

            {submissions.length ? (
              submissions.map((n) => (
                <div key={n} className="mt-5 rounded-xl border border-ink-600/70 p-4">
                  <p className="text-xs font-medium text-ink-400">
                    Submission {n}
                    {n === submissions[0] && submissions.length > 1 ? ' (latest)' : ''}
                  </p>
                  <dl className="mt-2 space-y-2 text-sm">
                    {c.fields
                      .filter((f) => f.submission === n)
                      .map((f) => (
                        <div key={f.id}>
                          <dt className="text-xs text-ink-400">{f.label}</dt>
                          <dd className={`break-all text-ink-100 ${f.type === 'txid' || f.type === 'reference' ? 'font-mono' : ''}`}>{f.value}</dd>
                        </div>
                      ))}
                  </dl>
                  {c.files.some((f) => f.submission === n) ? (
                    <div className="mt-3 flex flex-wrap gap-3">
                      {c.files
                        .filter((f) => f.submission === n)
                        .map((f) => {
                          const href = `/dashboard/confirmations/${c.id}/files/${f.id}`;
                          return f.contentType.startsWith('image/') ? (
                            <a key={f.id} href={href} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border border-ink-600/70 hover:border-mint/60" title={f.name}>
                              {/* eslint-disable-next-line @next/next/no-img-element -- private, served by our own route */}
                              <img src={href} alt={`Receipt: ${f.name}`} className="h-36 w-36 object-cover" loading="lazy" />
                            </a>
                          ) : (
                            <a key={f.id} href={href} target="_blank" rel="noreferrer" className="flex h-36 w-36 flex-col items-center justify-center gap-2 rounded-lg border border-ink-600/70 p-2 text-center text-xs text-ink-200 hover:border-mint/60">
                              <span className="rounded bg-ink-700 px-2 py-1 font-mono text-[11px]">PDF</span>
                              <span className="line-clamp-2 break-all">{f.name}</span>
                            </a>
                          );
                        })}
                    </div>
                  ) : null}
                </div>
              ))
            ) : (
              <p className="mt-5 text-sm text-ink-400">The buyer has not sent the form.</p>
            )}

            {c.infoRequest ? (
              <p className="mt-5 text-sm text-ink-300">
                <span className="text-xs text-ink-400">You asked: </span>
                {c.infoRequest}
              </p>
            ) : null}
            {c.decisionNote ? (
              <p className="mt-3 text-sm text-ink-300">
                <span className="text-xs text-ink-400">Decision note ({c.decidedBy}): </span>
                {c.decisionNote}
              </p>
            ) : null}
          </Section>

          {canDecide ? (
            <Section title="Decision" description="Approving marks the order paid and delivers it. Only approve when you can see the money arrived.">
              <div className="space-y-5">
                <ActionForm action={approveAction}>
                  <input type="hidden" name="id" value={c.id} />
                  <Field label="Note (optional)" htmlFor="approve-note">
                    <input id="approve-note" name="note" maxLength={1000} className="input" />
                  </Field>
                  <SubmitButton confirm="Mark this order paid and deliver it?">Approve payment</SubmitButton>
                </ActionForm>
                <ActionForm action={requestInfoAction}>
                  <input type="hidden" name="id" value={c.id} />
                  <Field label="Ask the buyer for more" htmlFor="info-note" hint="Emailed to the buyer. They answer from their payment page.">
                    <textarea id="info-note" name="note" rows={2} maxLength={1000} required className="input" />
                  </Field>
                  <SubmitButton variant="ghost">Request information</SubmitButton>
                </ActionForm>
                <ActionForm action={rejectAction}>
                  <input type="hidden" name="id" value={c.id} />
                  <Field label="Reason for rejecting" htmlFor="reject-note" hint="Emailed to the buyer. The order is cancelled.">
                    <textarea id="reject-note" name="note" rows={2} maxLength={1000} required className="input" />
                  </Field>
                  <SubmitButton variant="danger" confirm="Reject this payment and cancel the order?">
                    Reject
                  </SubmitButton>
                </ActionForm>
              </div>
            </Section>
          ) : null}
        </div>

        <div className="space-y-6">
          <Section title="Customer">
            <dl className="space-y-2 text-sm">
              <div><dt className="text-xs text-ink-400">Name</dt><dd className="text-ink-100">{o.buyerName}</dd></div>
              <div><dt className="text-xs text-ink-400">Email</dt><dd className="break-all text-ink-100">{o.buyerEmail}</dd></div>
              {o.buyerPhone ? <div><dt className="text-xs text-ink-400">Phone</dt><dd className="text-ink-100">{o.buyerPhone}</dd></div> : null}
              {o.buyerCountry ? <div><dt className="text-xs text-ink-400">Country</dt><dd className="text-ink-100">{o.buyerCountry}</dd></div> : null}
            </dl>
            <a href={`mailto:${o.buyerEmail}?subject=${encodeURIComponent(`Payment ${o.paymentId ?? o.ref}`)}`} className="btn-ghost mt-4 inline-flex !text-xs">
              Email the customer
            </a>
          </Section>

          <Section title="History">
            <ol className="space-y-3 text-sm">
              {o.events.map((e) => (
                <li key={e.id}>
                  <p className="text-ink-100">{e.note || e.type}</p>
                  <p className="text-xs text-ink-400">
                    {e.createdAt.toISOString().slice(0, 16).replace('T', ' ')} · {e.actor}
                  </p>
                </li>
              ))}
            </ol>
          </Section>
        </div>
      </div>
    </>
  );
}
