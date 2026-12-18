import type { Metadata } from 'next';
import Link from 'next/link';
import { requireTenant } from '@/lib/tenancy';
import { env } from '@/lib/env';
import { entitlementsFor } from '@/lib/entitlements';
import { API_SECTIONS, WEBHOOK_EVENT_DOCS, WEBHOOK_VERIFY_EXAMPLE, type ApiEndpoint } from '@/lib/api-docs';
import { MAX_ATTEMPTS, RETRY_DELAYS_MS } from '@/lib/webhook-schedule';
import { Banner, PageHeader } from '@/components/ui';

export const metadata: Metadata = { title: 'API reference' };

const METHOD_STYLE: Record<string, string> = {
  GET: 'border-sky-400/40 bg-sky-400/10 text-sky-300',
  POST: 'border-mint/40 bg-mint/10 text-mint',
  PUT: 'border-amber-400/40 bg-amber-400/10 text-amber-200',
  DELETE: 'border-red-400/40 bg-red-400/10 text-red-300',
};

function Code({ children }: { children: string }) {
  return (
    <pre className="overflow-x-auto rounded-xl border border-ink-600/70 bg-ink-950/70 p-3.5 font-mono text-xs leading-relaxed text-ink-100">
      {children}
    </pre>
  );
}

function delay(ms: number): string {
  return ms >= 3_600_000 ? `${ms / 3_600_000} h` : `${ms / 60_000} min`;
}

function Endpoint({ e, base }: { e: ApiEndpoint; base: string }) {
  const curl = [
    `curl -X ${e.method} ${base}${e.path.replace(/\{(\w+)\}/g, ':$1')} \\`,
    `  -H "Authorization: Bearer $METHODEPAY_KEY"${e.body ? ' \\' : ''}`,
    ...(e.body ? [`  -H "Content-Type: application/json" \\`, `  -d '${e.body.replace(/\n\s*/g, ' ')}'`] : []),
  ].join('\n');
  return (
    <article id={e.id} className="card scroll-mt-24 space-y-4 p-5">
      <header className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold ${METHOD_STYLE[e.method]}`}>{e.method}</span>
          <code className="break-all font-mono text-sm text-white">/api/v1{e.path}</code>
          <span className="rounded-full border border-ink-600 px-2 py-0.5 text-[10px] uppercase tracking-wider text-ink-300">
            {e.scope === 'write' ? 'read + write key' : 'any key'}
          </span>
        </div>
        <h3 className="text-base font-semibold text-white">{e.title}</h3>
        <p className="text-sm leading-relaxed text-ink-300">{e.description}</p>
      </header>

      {e.params?.length ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead className="text-xs uppercase tracking-wider text-ink-400">
              <tr>
                <th className="pb-2 font-medium">Parameter</th>
                <th className="pb-2 font-medium">In</th>
                <th className="pb-2 font-medium">Type</th>
                <th className="pb-2 font-medium">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-700/60">
              {e.params.map((p) => (
                <tr key={`${p.in}-${p.name}`} className="align-top">
                  <td className="py-2 pr-3 font-mono text-xs text-white">
                    {p.name}
                    {p.required ? <span className="ml-1 text-red-300">*</span> : null}
                  </td>
                  <td className="py-2 pr-3 text-xs text-ink-400">{p.in}</td>
                  <td className="py-2 pr-3 font-mono text-xs text-ink-300">{p.type}</td>
                  <td className="py-2 text-xs text-ink-200">{p.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <div className="grid gap-4 2xl:grid-cols-2">
        <div className="min-w-0 space-y-1.5">
          <p className="text-xs font-medium uppercase tracking-wider text-ink-400">Request</p>
          <Code>{curl}</Code>
        </div>
        <div className="min-w-0 space-y-1.5">
          <p className="text-xs font-medium uppercase tracking-wider text-ink-400">Response</p>
          <Code>{e.response}</Code>
        </div>
      </div>

      {e.errors?.length ? (
        <div>
          <p className="mb-1.5 text-xs font-medium uppercase tracking-wider text-ink-400">Errors</p>
          <ul className="space-y-1 text-xs">
            {e.errors.map((x) => (
              <li key={`${x.status}-${x.code}`} className="text-ink-300">
                <span className="font-mono text-white">{x.status}</span> <span className="font-mono text-ink-400">{x.code}</span> — {x.when}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </article>
  );
}

export default async function ApiReferencePage() {
  const { account } = await requireTenant();
  const hasApi = entitlementsFor(account).apiAccess;
  const base = `${env.appUrl}/api/v1`;

  return (
    <>
      <PageHeader
        title="API reference"
        description="Read and act on your store from your own code: orders, payment confirmations, products, coupons and webhooks."
        action={
          <Link href="/dashboard/developers" className="btn-ghost !py-2 !text-xs">
            API keys and webhooks
          </Link>
        }
      />

      {!hasApi ? (
        <div className="mb-6">
          <Banner tone="warn">Your plan does not include API access, so every call will return 401. Upgrade to use the API.</Banner>
        </div>
      ) : null}

      <div className="grid gap-8 lg:grid-cols-[200px_1fr]">
        <nav className="hidden lg:block" aria-label="API sections">
          <ul className="sticky top-24 space-y-3 text-sm">
            <li><a href="#basics" className="text-ink-200 hover:text-white">Basics</a></li>
            {API_SECTIONS.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="text-ink-200 hover:text-white">{s.title}</a>
                <ul className="mt-1.5 space-y-1 border-l border-ink-700 pl-3 text-xs">
                  {s.endpoints.map((e) => (
                    <li key={e.id}><a href={`#${e.id}`} className="text-ink-400 hover:text-white">{e.title}</a></li>
                  ))}
                </ul>
              </li>
            ))}
            <li><a href="#webhooks" className="text-ink-200 hover:text-white">Webhooks</a></li>
          </ul>
        </nav>

        <div className="min-w-0 space-y-10">
          <section id="basics" className="card scroll-mt-24 space-y-4 p-5 text-sm leading-relaxed text-ink-200">
            <h2 className="text-lg font-semibold text-white">Basics</h2>
            <div>
              <p className="mb-1.5 text-xs font-medium uppercase tracking-wider text-ink-400">Base URL</p>
              <Code>{base}</Code>
            </div>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>
                <strong className="text-white">Authentication.</strong> Send an API key from{' '}
                <Link href="/dashboard/developers" className="text-mint hover:underline">Developers</Link> as{' '}
                <code className="font-mono text-xs">Authorization: Bearer mp_live_…</code>. Keep keys on your server; anyone holding one can act on your store.
              </li>
              <li>
                <strong className="text-white">Scopes.</strong> A read-only key can call every GET. Calls that change something need a read + write key, or return 403.
              </li>
              <li>
                <strong className="text-white">Errors</strong> come as{' '}
                <code className="font-mono text-xs">{'{ "error": { "code": "not_found", "message": "…" } }'}</code> with a matching HTTP status. The message is written to be shown to a person.
              </li>
              <li>
                <strong className="text-white">Amounts</strong> in responses are integers in minor units: 12900 is $129.00. Amounts you send (prices, fixed coupons) are in major units.
              </li>
              <li>
                <strong className="text-white">Pagination.</strong> Lists return <code className="font-mono text-xs">next_cursor</code>; pass it back to get the next page. It is null on the last page.
              </li>
              <li>
                <strong className="text-white">Safe to repeat.</strong> Marking paid and approving are idempotent: running your reconciliation twice never delivers twice.
              </li>
              <li>
                <strong className="text-white">Money never passes through MethodePay.</strong> Refunds are recorded here and sent from your own processor or wallet.
              </li>
            </ul>
          </section>

          {API_SECTIONS.map((s) => (
            <section key={s.id} id={s.id} className="scroll-mt-24 space-y-4">
              <div>
                <h2 className="text-lg font-semibold text-white">{s.title}</h2>
                <p className="mt-1 text-sm leading-relaxed text-ink-300">{s.intro}</p>
              </div>
              {s.endpoints.map((e) => (
                <Endpoint key={e.id} e={e} base={base} />
              ))}
            </section>
          ))}

          <section id="webhooks" className="card scroll-mt-24 space-y-4 p-5 text-sm leading-relaxed text-ink-200">
            <h2 className="text-lg font-semibold text-white">Webhooks</h2>
            <p>
              Add an endpoint in{' '}
              <Link href="/dashboard/webhooks" className="text-mint hover:underline">Webhooks</Link> and choose its events. Each event is a POST with a JSON body:
            </p>
            <Code>{`{ "id": "<delivery id>", "event": "order.paid", "created": 1797598287, "attempt": 1, "data": { … } }`}</Code>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-left text-sm">
                <thead className="text-xs uppercase tracking-wider text-ink-400">
                  <tr>
                    <th className="pb-2 font-medium">Event</th>
                    <th className="pb-2 font-medium">When</th>
                    <th className="pb-2 font-medium">data</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-700/60">
                  {WEBHOOK_EVENT_DOCS.map((w) => (
                    <tr key={w.event} className="align-top">
                      <td className="py-2 pr-3 font-mono text-xs text-white">{w.event}</td>
                      <td className="py-2 pr-3 text-xs text-ink-200">{w.when}</td>
                      <td className="py-2 font-mono text-xs text-ink-300">{w.data}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>
              Headers: <code className="font-mono text-xs">MethodePay-Event</code>, <code className="font-mono text-xs">MethodePay-Delivery</code> (the same on every retry, so you can ignore duplicates),{' '}
              <code className="font-mono text-xs">MethodePay-Attempt</code> and <code className="font-mono text-xs">MethodePay-Signature: t=&lt;unix time&gt;,v1=&lt;hex&gt;</code>. The signature is an HMAC-SHA256 of{' '}
              <code className="font-mono text-xs">t + "." + raw body</code> with the endpoint’s secret. Check it before trusting the body:
            </p>
            <Code>{WEBHOOK_VERIFY_EXAMPLE}</Code>
            <p>
              Reply with any 2xx within 10 seconds. Anything else is retried after {RETRY_DELAYS_MS.map(delay).join(', ')} ({MAX_ATTEMPTS} attempts in all). A 4xx other than 408, 409, 425 or 429 is treated as a refusal and not retried. Do slow work after replying.
            </p>
          </section>
        </div>
      </div>
    </>
  );
}
