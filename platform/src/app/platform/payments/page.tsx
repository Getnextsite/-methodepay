import { EmptyState, PageHeader, Section } from '@/components/ui';
import { listPlanOrders } from '@/lib/merchants';
import { requirePlatformAdmin } from '@/lib/platform';
import { PlanOrders } from '../parts';

export const dynamic = 'force-dynamic';

export default async function PlanPaymentsPage() {
  await requirePlatformAdmin();
  const [waiting, done] = await Promise.all([listPlanOrders({ open: true }), listPlanOrders({ open: false })]);
  return (
    <div className="space-y-6">
      <PageHeader title="Plan payments" description="What merchants pay you for their plans. Crypto and on-ramp payments confirm by themselves; WhatsApp and bank payments wait for you." />
      <Section title="To approve" description="Turn a plan on only after you see the money in your own account.">
        {waiting.length ? <PlanOrders orders={waiting} /> : <EmptyState title="Nothing to approve" description="When a merchant orders a plan, it shows here." />}
      </Section>
      <Section title="Done" description="The last 100.">
        {done.length ? <PlanOrders orders={done} /> : <p className="text-sm text-ink-300">None yet.</p>}
      </Section>
    </div>
  );
}
