import { PageHeader, Section } from '@/components/ui';
import { checkSources, requirePlatformAdmin } from '@/lib/platform';

export const dynamic = 'force-dynamic';

export default async function PlatformSourcesPage() {
  await requirePlatformAdmin();
  const networks = await checkSources();
  return (
    <div className="space-y-6">
      <PageHeader
        title="Blockchain sources"
        description="Each source was asked for its newest block just now. The first that works is used; the others take over when it fails. Reload to ask again."
      />
      <div className="grid gap-6 lg:grid-cols-2">
        {networks.map((n) => (
          <Section key={n.id} title={n.name} description={`${n.sources.filter((s) => s.height !== null).length} of ${n.sources.length} answered`}>
            <ul className="divide-y divide-ink-600">
              {n.sources.map((s, i) => (
                <li key={`${s.host}${i}`} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5 first:pt-0 last:pb-0">
                  <span className="break-all text-sm text-white">{s.host}</span>
                  <span className={`text-xs tabular-nums ${s.height === null ? 'text-amber-200' : 'text-ink-300'}`}>
                    {s.height === null ? s.error : `block ${s.height.toLocaleString('en')} · ${s.ms} ms`}
                  </span>
                </li>
              ))}
            </ul>
          </Section>
        ))}
      </div>
    </div>
  );
}
