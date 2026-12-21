import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { requireTenant } from '@/lib/tenancy';
import { prisma } from '@/lib/db';
import { methodDefinition } from '@/lib/gateway/registry';
import { currentDefinition, storageConfigured } from '@/lib/confirmation/service';
import { CHANNELS, FIELD_LABELS, FIELD_TYPES, LIMITS } from '@/lib/confirmation/profile';
import { parseConfirmChannels } from '@/lib/confirm-channels';
import { Banner, Field, PageHeader, Section } from '@/components/ui';
import { ActionForm, SubmitButton } from '@/components/action-form';
import { saveProfileAction } from '../../actions';
import { methodKeyAllowed } from '../../method-key';

export const metadata: Metadata = { title: 'Confirmation settings' };

const CHANNEL_NAMES = { whatsapp: 'WhatsApp', email: 'Email', telegram: 'Telegram' } as const;

export default async function ConfirmationSettingsPage(props: { params: Promise<{ key: string }> }) {
  const params = await props.params;
  const key = params.key;
  if (!methodKeyAllowed(key)) notFound();
  const { account } = await requireTenant();

  const manual = key.startsWith('manual_')
    ? await prisma.manualMethod.findUnique({ where: { accountId_slot: { accountId: account.id, slot: Number(key.slice(7)) } } })
    : null;
  const name = manual?.name || methodDefinition(key)?.defaultLabel || key;
  const backHref = manual ? `/dashboard/methods/manual/${manual.slot}` : `/dashboard/methods/${key}`;

  const [{ definition: def, version }, settings] = await Promise.all([
    currentDefinition(account.id, key),
    prisma.notificationSettings.findUnique({ where: { accountId: account.id } }),
  ]);
  const store = parseConfirmChannels(settings?.confirmChannels);
  const destination = {
    whatsapp: Boolean(settings?.confirmWhatsapp?.replace(/\D/g, '')),
    email: Boolean(store.emailTo || settings?.supportEmail),
    telegram: Boolean(settings?.confirmTelegram),
  };
  const missing = CHANNELS.filter((c) => def.channels[c] !== 'off' && !destination[c]);
  const rows = Array.from({ length: LIMITS.fields }, (_, i) => def.fields[i] ?? null);
  const storage = storageConfigured();

  return (
    <>
      <PageHeader
        title={`Confirmation for ${name}`}
        description="What a buyer must send after paying with this method, before you review it. Every method has its own settings."
        action={
          <Link href={backHref} className="btn-ghost">
            Back to {name}
          </Link>
        }
      />

      {missing.length ? (
        <div className="mb-6">
          <Banner
            tone="warn"
            action={
              <Link href="/dashboard/notifications" className="btn-ghost !py-2 !text-xs">
                Add it
              </Link>
            }
          >
            {missing.map((c) => CHANNEL_NAMES[c]).join(' and ')} {missing.length > 1 ? 'are' : 'is'} switched on but has nowhere to send
            messages, so buyers will not see {missing.length > 1 ? 'them' : 'it'}.
          </Banner>
        </div>
      ) : null}

      <ActionForm action={saveProfileAction} className="space-y-6">
        <input type="hidden" name="methodKey" value={key} />

        <Section
          title="Confirmation channels"
          description="Each button opens the app with a message quoting the Payment ID. Opening it is recorded as opened, never as sent."
        >
          <div className="grid gap-4 sm:grid-cols-3">
            {CHANNELS.map((c) => (
              <Field key={c} label={CHANNEL_NAMES[c]} htmlFor={`ch_${c}`}>
                <select id={`ch_${c}`} name={`ch_${c}`} defaultValue={def.channels[c]} className="input">
                  <option value="off">Disabled</option>
                  <option value="optional">Optional</option>
                  <option value="required">Required</option>
                </select>
              </Field>
            ))}
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label="What counts as confirmed" htmlFor="rule">
              <select id="rule" name="rule" defaultValue={def.rule} className="input">
                <option value="any">Any one: the form, or one channel</option>
                <option value="all">All required: the form and every required channel</option>
              </select>
            </Field>
            <Field
              label="Screenshot or receipt upload"
              htmlFor="upload"
              hint={
                storage
                  ? 'Photos, screenshots or PDFs up to 4 MB, at most 3 per submission. Stored privately; only your team sees them.'
                  : 'File storage is not connected on this server yet, so buyers are not asked for files.'
              }
            >
              <select id="upload" name="upload" defaultValue={def.upload} className="input" disabled={!storage}>
                <option value="off">Disabled</option>
                <option value="optional">Optional</option>
                <option value="required">Required</option>
              </select>
              {!storage ? <input type="hidden" name="upload" value={def.upload} /> : null}
            </Field>
          </div>
        </Section>

        <Section
          title="Confirmation form"
          description="Up to 8 rows, in the order you number them. Set a row to Disabled to remove it. An instructions row shows its help text and asks for nothing."
        >
          <div className="space-y-3">
            {rows.map((f, i) => (
              <div key={i} className="grid gap-2 rounded-xl border border-ink-600/70 p-3 sm:grid-cols-[60px_1.2fr_1fr_130px] lg:grid-cols-[60px_1.2fr_1fr_130px_1.6fr]">
                <input name={`f${i}_order`} type="number" min={1} max={99} defaultValue={i + 1} aria-label={`Row ${i + 1} position`} className="input" />
                <input name={`f${i}_label`} defaultValue={f?.label ?? ''} maxLength={LIMITS.label} placeholder="Label" aria-label={`Row ${i + 1} label`} className="input" />
                <select name={`f${i}_type`} defaultValue={f?.type ?? 'reference'} aria-label={`Row ${i + 1} type`} className="input">
                  {FIELD_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {FIELD_LABELS[t]}
                    </option>
                  ))}
                </select>
                <select
                  name={`f${i}_req`}
                  defaultValue={f ? (f.required ? 'required' : 'optional') : 'off'}
                  aria-label={`Row ${i + 1} requirement`}
                  className="input"
                >
                  <option value="off">Disabled</option>
                  <option value="optional">Optional</option>
                  <option value="required">Required</option>
                </select>
                <input
                  name={`f${i}_help`}
                  defaultValue={f?.help ?? ''}
                  maxLength={LIMITS.instructions}
                  placeholder="Help text (or the instructions)"
                  aria-label={`Row ${i + 1} help text`}
                  className="input sm:col-span-4 lg:col-span-1"
                />
              </div>
            ))}
          </div>
        </Section>

        <Section title="Messages and timing">
          <div className="space-y-4">
            <Field label="Instructions shown above the form" htmlFor="instructions">
              <textarea id="instructions" name="instructions" rows={3} defaultValue={def.instructions} maxLength={LIMITS.instructions} className="input" />
            </Field>
            <Field
              label="Prefilled message"
              htmlFor="messageTemplate"
              hint="Used for WhatsApp, email and Telegram. Blank uses your store message. Placeholders: {payment_id} {order_ref} {amount} {currency} {product_name} {buyer_name}. The Payment ID is always added."
            >
              <textarea id="messageTemplate" name="messageTemplate" rows={3} defaultValue={def.messageTemplate} maxLength={LIMITS.template} className="input" />
            </Field>
            <Field label="Time to confirm" htmlFor="expiryHours" hint="Hours after the payment starts. 0 means no limit beyond the order's own expiry.">
              <input id="expiryHours" name="expiryHours" type="number" min={0} max={LIMITS.maxExpiryHours} defaultValue={def.expiryHours} className="input max-w-[160px]" />
            </Field>
          </div>
        </Section>

        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton>Save settings</SubmitButton>
          <span className="text-xs text-ink-400">
            {version ? `Current version: ${version}.` : 'Using your store-wide confirmation settings until you save.'} Payments already started keep the version they began with.
          </span>
        </div>
      </ActionForm>
    </>
  );
}
