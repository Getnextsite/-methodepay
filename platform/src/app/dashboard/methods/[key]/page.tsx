import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { requireTenant } from '@/lib/tenancy';
import { prisma } from '@/lib/db';
import { methodDefinition } from '@/lib/gateway/registry';
import { publicConfig } from '@/lib/gateway/config';
import { canUseMethod, entitlementsFor, PLANS, tierUnlocking } from '@/lib/entitlements';
import { env } from '@/lib/env';
import { Banner, PageHeader, Section } from '@/components/ui';
import { MethodIcon } from '@/components/checkout/method-icon';
import { MethodConfigForm } from './form';

export async function generateMetadata(props: { params: Promise<{ key: string }> }): Promise<Metadata> {
  const params = await props.params;
  const def = methodDefinition(params.key);
  return { title: def ? def.defaultLabel : 'Payment method' };
}

export default async function MethodPage(props: { params: Promise<{ key: string }> }) {
  const params = await props.params;
  const def = methodDefinition(params.key);
  if (!def) notFound();

  const { account } = await requireTenant();
  const ent = entitlementsFor(account);
  const allowed = canUseMethod(ent, def.key);
  const needed = tierUnlocking(def.key);

  const row = await prisma.paymentMethodConfig.findUnique({
    where: { accountId_key: { accountId: account.id, key: def.key } },
  });

  const walletCount =
    def.key === 'crypto' ? await prisma.wallet.count({ where: { accountId: account.id, active: true } }) : 0;

  return (
    <>
      <PageHeader
        title={row?.label?.trim() || def.defaultLabel}
        description={def.setupHint}
        action={
          <div className="flex flex-wrap gap-2">
            {def.settlement === 'manual' ? (
              <Link href={`/dashboard/confirmations/settings/${def.key}`} className="btn-ghost">
                Confirmation settings
              </Link>
            ) : null}
            <Link href="/dashboard/methods" className="btn-ghost">
              All methods
            </Link>
          </div>
        }
      />

      {!allowed && needed ? (
        <Banner
          tone="info"
          action={
            <Link href="/dashboard/billing" className="btn-ghost !py-2 !text-xs">
              See plans
            </Link>
          }
        >
          {def.defaultLabel} is part of the <strong>{PLANS[needed].label}</strong> plan and your
          store is on {ent.label}. You can fill the settings in now — the checkout switch unlocks
          when you upgrade.
        </Banner>
      ) : null}

      {def.key === 'crypto' && walletCount === 0 ? (
        <Banner
          tone="warn"
          action={
            <Link href="/dashboard/wallets" className="btn-ghost !py-2 !text-xs">
              Add a wallet
            </Link>
          }
        >
          Direct crypto needs at least one wallet address before buyers can see it.
        </Banner>
      ) : null}

      {def.key === 'stripe' ? (
        <Banner tone="info">
          Point a Stripe webhook at{' '}
          <code className="rounded bg-ink-950 px-1.5 py-0.5 text-xs text-mint">
            {env.appUrl}/api/webhooks/stripe
          </code>{' '}
          for the <code className="text-xs">checkout.session.completed</code>,{' '}
          <code className="text-xs">charge.refunded</code>,{' '}
          <code className="text-xs">charge.dispute.created</code> and{' '}
          <code className="text-xs">charge.dispute.closed</code> events, then paste its signing secret
          below. Without it, card payments will not confirm themselves.
        </Banner>
      ) : null}

      {def.key === 'amazon_giftcard' ? (
        <Banner tone="warn">
          Gift-card codes are encrypted at rest, hidden from every notification, revealed only by an
          audited action, and erased when you mark the order paid. MethodePay never checks a balance
          or redeems a code — you verify each one in Amazon yourself.
        </Banner>
      ) : null}

      <Section>
        <div className="mb-5 flex items-center gap-3">
          <MethodIcon rail={def.key} tone={def.tone} size={52} />
          <div className="min-w-0">
            <p className="text-sm font-medium text-white">{def.defaultLabel}</p>
            <p className="text-xs text-ink-400">This logo appears on the button at checkout.</p>
          </div>
        </div>
        <MethodConfigForm
          methodKey={def.key}
          definition={{
            fields: def.fields,
            defaultLabel: def.defaultLabel,
            defaultDescription: def.defaultDescription,
          }}
          enabled={Boolean(row?.enabled)}
          canEnable={allowed}
          label={row?.label ?? ''}
          description={row?.description ?? ''}
          iconUrl={row?.iconUrl ?? ''}
          values={publicConfig(row, def.key)}
        />
      </Section>
    </>
  );
}
