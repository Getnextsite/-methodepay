import type { Metadata } from 'next';
import { revalidatePath } from 'next/cache';
import { requireTenant, assertRole, ForbiddenError } from '@/lib/tenancy';
import { prisma } from '@/lib/db';
import { POPUP_LIMITS, POPUP_WINDOWS, buildPopups, parseSalesPopups } from '@/lib/sales-popups';
import { realSales } from '@/lib/sales-popups-data';
import { Field, PageHeader, Section } from '@/components/ui';
import { ActionForm, SubmitButton, type ActionState } from '@/components/action-form';

export const metadata: Metadata = { title: 'Sales popups' };

async function savePopupsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  'use server';
  const lines = String(formData.get('messages') ?? '')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  if (lines.length > POPUP_LIMITS.messages) {
    return { error: `Use at most ${POPUP_LIMITS.messages} messages, one per line.` };
  }
  if (lines.some((line) => line.length > POPUP_LIMITS.messageLength)) {
    return { error: `Keep each message under ${POPUP_LIMITS.messageLength} characters.` };
  }
  const accent = String(formData.get('accent') ?? '').trim();
  const salesPopups = parseSalesPopups({
    enabled: formData.get('enabled') === 'on',
    showSales: formData.get('showSales') === 'on',
    showCountry: formData.get('showCountry') === 'on',
    minSales: formData.get('minSales'),
    windowDays: formData.get('windowDays'),
    messages: lines,
    position: formData.get('position'),
    delaySeconds: formData.get('delaySeconds'),
    gapSeconds: formData.get('gapSeconds'),
    accent,
  });
  if (accent && !salesPopups.accent) return { error: 'The colour has to look like #00ffa3.' };
  if (salesPopups.enabled && !salesPopups.showSales && !lines.length) {
    return { error: 'Write at least one message, or switch on recent sales, before turning popups on.' };
  }

  try {
    const tenant = await requireTenant();
    assertRole(tenant, 'ADMIN');
    await prisma.checkoutProfile.upsert({
      where: { accountId: tenant.account.id },
      create: { accountId: tenant.account.id, salesPopups },
      update: { salesPopups },
    });
  } catch (error) {
    if (error instanceof ForbiddenError) return { error: error.message };
    throw error;
  }
  revalidatePath('/dashboard/popups');
  return { message: salesPopups.enabled ? 'Saved. Popups are on.' : 'Saved. Popups are off.' };
}

export default async function PopupsPage() {
  const { account } = await requireTenant();
  const [profile, product] = await Promise.all([
    prisma.checkoutProfile.upsert({ where: { accountId: account.id }, create: { accountId: account.id }, update: {} }),
    prisma.product.findFirst({
      where: { accountId: account.id, active: true, linkOnly: false },
      orderBy: { createdAt: 'desc' },
      select: { slug: true },
    }),
  ]);
  const settings = parseSalesPopups(profile.salesPopups);
  const now = new Date();
  const sales = await realSales(account.id, settings, now);
  const items = buildPopups(settings, sales, now);
  const enough = sales.length >= settings.minSales;

  return (
    <>
      <PageHeader
        title="Sales popups"
        description="Small notices in the corner of your checkout that give buyers a reason to finish: your own messages, and sales you really made."
        action={
          product ? (
            <a href={`/c/${account.slug}/${product.slug}`} target="_blank" rel="noreferrer" className="btn-ghost">
              Open my checkout
            </a>
          ) : undefined
        }
      />

      <div className="space-y-6">
        <ActionForm action={savePopupsAction} className="space-y-6">
          <Section title="Your messages" description="Shown from day one, even before your first sale.">
            <div className="space-y-4">
              <label className="flex items-center gap-2.5 text-sm text-ink-100">
                <input type="checkbox" name="enabled" defaultChecked={settings.enabled} />
                Show popups at checkout
              </label>
              <Field
                label="Messages"
                htmlFor="messages"
                hint={`One per line, up to ${POPUP_LIMITS.messages}. Buyers rely on these, so only promise what you do.`}
              >
                <textarea
                  id="messages"
                  name="messages"
                  rows={5}
                  defaultValue={settings.messages.join('\n')}
                  placeholder={'Instant delivery by email\nSupport replies within 24 hours'}
                  className="input"
                />
              </Field>
            </div>
          </Section>

          <Section
            title="Recent sales"
            description="Taken from your paid orders. Never shows a name or email, and leaves out renewals, refunds, payment links and orders placed by your own team."
          >
            <div className="space-y-4">
              <label className="flex items-center gap-2.5 text-sm text-ink-100">
                <input type="checkbox" name="showSales" defaultChecked={settings.showSales} />
                Show recent sales
              </label>
              <label className="flex items-center gap-2.5 text-sm text-ink-100">
                <input type="checkbox" name="showCountry" defaultChecked={settings.showCountry} />
                Include the buyer&apos;s country
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Only after this many sales" htmlFor="minSales" hint="Hidden until you reach it.">
                  <input id="minSales" name="minSales" type="number" min={1} max={POPUP_LIMITS.maxMinSales} defaultValue={settings.minSales} className="input" />
                </Field>
                <Field label="Count sales from" htmlFor="windowDays">
                  <select id="windowDays" name="windowDays" defaultValue={settings.windowDays} className="input">
                    {POPUP_WINDOWS.map((d) => (
                      <option key={d} value={d}>
                        The last {d} days
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <p className="text-xs text-ink-400">
                {enough
                  ? `You have enough sales in the last ${settings.windowDays} days for these to show.`
                  : `${sales.length} of ${settings.minSales} sales in the last ${settings.windowDays} days, so these stay hidden for now.`}
              </p>
            </div>
          </Section>

          <Section title="Look and timing" description="Each popup shows once per visit. They wait while the buyer is typing and never sit on the Pay button.">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Field label="Position" htmlFor="position" hint="On phones they appear at the top.">
                <select id="position" name="position" defaultValue={settings.position} className="input">
                  <option value="left">Bottom left</option>
                  <option value="right">Bottom right</option>
                </select>
              </Field>
              <Field label="First one after" htmlFor="delaySeconds" hint="Seconds, 2 to 60.">
                <input id="delaySeconds" name="delaySeconds" type="number" min={2} max={60} defaultValue={settings.delaySeconds} className="input" />
              </Field>
              <Field label="Pause between" htmlFor="gapSeconds" hint="Seconds, 5 to 120.">
                <input id="gapSeconds" name="gapSeconds" type="number" min={5} max={120} defaultValue={settings.gapSeconds} className="input" />
              </Field>
              <Field label="Colour" htmlFor="accent" hint="Blank uses your checkout colour.">
                <input id="accent" name="accent" defaultValue={settings.accent} placeholder="#00ffa3" maxLength={7} className="input" />
              </Field>
            </div>
          </Section>

          <SubmitButton>Save popups</SubmitButton>
        </ActionForm>

        <Section title="What buyers see now" description="In this order, with your saved settings.">
          {items.length ? (
            <ol className="space-y-2">
              {items.map((item, i) => (
                <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-4 rounded-xl border border-ink-600/70 px-4 py-2.5 text-sm">
                  <span className="text-ink-100">{item.title}</span>
                  <span className="text-xs text-ink-400">{item.kind === 'sale' ? item.detail : 'Your message'}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-ink-400">
              {settings.enabled ? 'Nothing yet. Add a message, or wait for enough sales.' : 'Nothing. Popups are switched off.'}
            </p>
          )}
        </Section>
      </div>
    </>
  );
}
