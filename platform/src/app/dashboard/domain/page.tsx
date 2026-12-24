import type { Metadata } from 'next';
import Link from 'next/link';
import { prisma } from '@/lib/db';
import { dnsTarget } from '@/lib/domains/hosting';
import { proofName } from '@/lib/domains/service';
import { entitlementsFor } from '@/lib/entitlements';
import { requireTenant } from '@/lib/tenancy';
import { CopyButton } from '@/components/copy-button';
import { CopyBox, Field, PageHeader, Section, UpgradeHint } from '@/components/ui';
import { addDomainAction, checkDomainAction, removeDomainAction } from './actions';
import { DomainForm } from './domain-form';

export const metadata: Metadata = { title: 'Checkout address' };
export const dynamic = 'force-dynamic';

function Dns({ step, title, type, name, value }: { step: number; title: string; type: string; name: string; value: string }) {
  return (
    <div className="rounded-xl border border-ink-600 p-4">
      <p className="text-sm font-medium text-white">
        {step}. {title}
      </p>
      <p className="mb-3 mt-1 text-[13px] text-ink-400">Type: {type}</p>
      <div className="grid gap-3 lg:grid-cols-2">
        {[
          ['Name', name],
          ['Value', value],
        ].map(([label, text]) => (
          <div key={label} className="flex min-w-0 items-end gap-2">
            <div className="min-w-0 flex-1">
              <CopyBox label={label} value={text} />
            </div>
            <CopyButton value={text} />
          </div>
        ))}
      </div>
    </div>
  );
}

export default async function DomainPage() {
  const { account, role } = await requireTenant();
  const allowed = entitlementsFor(account).customDomain;
  const canEdit = role === 'OWNER' || role === 'ADMIN';
  const [row, product] = await Promise.all([
    prisma.domain.findFirst({ where: { accountId: account.id } }),
    prisma.product.findFirst({ where: { accountId: account.id, active: true, linkOnly: false }, orderBy: { createdAt: 'desc' }, select: { slug: true } }),
  ]);
  const live = Boolean(row?.verifiedAt);

  return (
    <div className="space-y-6">
      <PageHeader title="Checkout address" description="Sell from an address on your own domain, such as pay.yourstore.com, instead of the MethodePay one." />

      {!allowed ? (
        <UpgradeHint>
          Your own checkout address is part of the Agency plan. <Link href="/dashboard/billing">See plans</Link>
          {row ? `. New links use the MethodePay address for now; links already shared on ${row.hostname} keep working.` : ''}
        </UpgradeHint>
      ) : null}

      {allowed && !row && canEdit ? (
        <Section title="Choose your address" description="You need a domain you already own. Your website stays where it is.">
          <DomainForm action={addDomainAction} label="Continue" busy="Checking…">
            <Field label="Address" htmlFor="hostname" hint="Put a word in front of your domain: pay, checkout or buy.">
              <input id="hostname" name="hostname" required maxLength={253} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="pay.yourstore.com" className="input max-w-md" />
            </Field>
          </DomainForm>
        </Section>
      ) : null}

      {row && live ? (
        <Section title={row.hostname} description="This address is working. Your links and emails to buyers use it, and links you shared before keep working.">
          <div className="space-y-4">
            {product ? <CopyBox label="For example" value={`https://${row.hostname}/${product.slug}`} /> : null}
            {canEdit && allowed ? <DomainForm action={checkDomainAction} label="Check it now" busy="Checking…" /> : null}
          </div>
        </Section>
      ) : null}

      {row && !live && allowed ? (
        <Section title={`Connect ${row.hostname}`} description="Sign in where you bought your domain, open its DNS settings and add these two records.">
          <div className="space-y-4">
            <Dns step={1} title="Shows that the domain is yours" type="TXT" name={proofName(row.hostname)} value={row.verifyToken} />
            <Dns step={2} title="Sends buyers to your checkout" type="CNAME" name={row.hostname} value={dnsTarget()} />
            <p className="text-[13px] leading-relaxed text-ink-400">
              Some companies add your domain to the name by themselves. If yours does, leave it out: type only the part in front. If you use Cloudflare, set the CNAME to
              “DNS only”.
            </p>
            {canEdit ? <DomainForm action={checkDomainAction} label="Check my records" busy="Checking…" /> : null}
            <p className="text-[13px] text-ink-400">You can close this page. We keep checking and email you when it works. Until then your links stay on the MethodePay address.</p>
          </div>
        </Section>
      ) : null}

      <Section title="Good to know">
        <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-ink-300">
          <li>Only your checkout, payment and order pages open on this address. You still sign in on MethodePay.</li>
          <li>Card, PayPal and crypto pages run by a payment company keep that company’s address.</li>
          <li>Website embed codes keep the MethodePay address, so your website never depends on these records.</li>
          <li>If the address stops working, new links go back to the MethodePay one and we tell you.</li>
        </ul>
      </Section>

      {row && canEdit ? (
        <Section title="Stop using this address" description="Links you shared on it will stop opening. Your MethodePay links are not affected.">
          <DomainForm action={removeDomainAction} label={`Remove ${row.hostname}`} busy="Removing…" danger confirm={`Remove ${row.hostname}? Links you shared on it will stop opening.`} />
        </Section>
      ) : null}
    </div>
  );
}
