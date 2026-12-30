import { ActionForm, SubmitButton } from '@/components/action-form';
import { Banner, PageHeader, Section, StatTile } from '@/components/ui';
import { orbitNetwork } from '@/lib/orbit/registry';
import { domainsToAddByHand } from '@/lib/domains/service';
import { platformOverview, requirePlatformAdmin } from '@/lib/platform';
import { pauseNetworkAction } from '../actions';

export const dynamic = 'force-dynamic';

const utc = (d: Date | null) => (d ? `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC` : 'never');

export default async function PlatformPage() {
  await requirePlatformAdmin();
  const [o, domains] = await Promise.all([platformOverview(), domainsToAddByHand()]);
  const minutes = o.health.workerSeen ? Math.round((Date.now() - o.health.workerSeen.getTime()) / 60_000) : null;
  const worker = { ok: 'Running', late: 'Stopped', never: 'Never started' }[o.health.worker];

  return (
    <div className="space-y-6">
      <PageHeader title="Crypto across all stores" description="How payment watching is doing. MethodePay never holds or moves money, and neither can this screen." />

      {o.health.worker === 'late' ? (
        <Banner tone="warn">The background worker last reported {minutes} minutes ago. See “The worker stopped” in docs/orbit-runbook.md.</Banner>
      ) : null}
      {!o.alertsSet ? (
        <Banner>Nobody is alerted when watching stops: set OPS_ALERT_EMAILS, or OPS_TELEGRAM_BOT_TOKEN and OPS_TELEGRAM_CHAT_ID, on the server.</Banner>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="Worker" value={worker} hint={minutes === null ? undefined : `Seen ${minutes} min ago`} tone={o.health.worker === 'ok' ? 'good' : 'warn'} />
        <StatTile label="Stores finding payments" value={String(o.storesWatching)} hint="Switched on under Payout addresses" />
        <StatTile label="Payments found, 30 days" value={String(o.paid)} hint="Matched and confirmed" />
        <StatTile label="Waiting for a merchant" value={String(o.review + o.loose)} hint="Payments to check, all stores" tone={o.review + o.loose ? 'warn' : 'default'} />
      </div>

      {domains.length ? (
        <Section title="Checkout addresses to switch on" description="These stores proved the address is theirs. Add each one to the app's project in Vercel, under Settings, Domains. The store is told once it works.">
          <ul className="space-y-1.5 text-sm text-ink-200">
            {domains.map((d) => (
              <li key={d.hostname}>
                <code className="font-mono text-white">{d.hostname}</code> · {d.store}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <Section
        title="Networks"
        description="Pause one when its sources are down or wrong. No new exact amounts are quoted on it; buyers get the address and paste their transaction ID. Amounts already shown are still watched and paid."
      >
        <ul className="divide-y divide-ink-600">
          {o.networks.map((n) => (
            <li key={n.id} className="grid gap-3 py-4 first:pt-0 last:pb-0 lg:grid-cols-[1fr_auto] lg:items-center">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-white">
                  {n.name}
                  <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${n.pause ? 'border-amber-400/40 bg-amber-400/10 text-amber-200' : 'border-mint/40 bg-mint/10 text-mint'}`}>
                    {n.pause ? 'Paused' : 'On'}
                  </span>
                </p>
                <p className="mt-1 text-xs tabular-nums text-ink-400">
                  {n.waiting} waiting · {n.confirming} confirming · {n.partPaid} part paid · {n.review} to check · {n.paid} paid in 30 days
                </p>
                {n.pause ? (
                  <p className="mt-1 break-words text-xs text-amber-200">
                    Since {utc(n.pause.since)}: {n.pause.reason}
                  </p>
                ) : null}
              </div>
              <ActionForm action={pauseNetworkAction} className="flex flex-wrap items-center gap-2">
                <input type="hidden" name="network" value={n.id} />
                <input type="hidden" name="pause" value={n.pause ? '0' : '1'} />
                {n.pause ? null : <input name="reason" required maxLength={300} placeholder="Why?" aria-label={`Why pause ${n.name}`} className="input !w-44 !py-1.5 text-sm" />}
                <SubmitButton variant="ghost">{n.pause ? 'Resume' : 'Pause'}</SubmitButton>
              </ActionForm>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Addresses that could not be read" description="The last look at each of these failed. One failure is a hiccup; an hour of them raises an alert.">
        {o.failing.length ? (
          <ul className="divide-y divide-ink-600">
            {o.failing.map((f) => (
              <li key={`${f.network}:${f.address}`} className="py-3 first:pt-0 last:pb-0">
                <p className="break-all text-sm text-white">
                  {orbitNetwork(f.network).name} · <span className="font-mono text-xs">{f.address}</span>
                </p>
                <p className="mt-0.5 break-words text-xs text-ink-400">
                  {f.error} · tried {utc(f.lastRunAt)}, last worked {utc(f.lastOkAt)}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-300">None.</p>
        )}
      </Section>
    </div>
  );
}
