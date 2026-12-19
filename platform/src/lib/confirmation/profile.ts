/**
 * Confirmation profiles: what a buyer must provide to confirm a payment on one
 * payment method. Pure and database-free, so the rules can be tested alone.
 *
 * Nothing here can mark a payment paid. A profile only decides when a buyer's
 * confirmation is complete enough to put in front of the merchant.
 */
import { randomInt } from 'node:crypto';
import { cleanTxid } from '../chain/networks';
import { parseConfirmChannels } from '../confirm-channels';

export type Requirement = 'off' | 'optional' | 'required';
export const FIELD_TYPES = ['reference', 'txid', 'text', 'email', 'phone', 'date', 'amount', 'instructions'] as const;
export type FieldType = (typeof FIELD_TYPES)[number];
export const CHANNELS = ['whatsapp', 'email', 'telegram'] as const;
export type Channel = (typeof CHANNELS)[number];

export type FieldDef = {
  key: string;
  label: string;
  type: FieldType;
  required: boolean;
  /** Help under the field; for `instructions`, the text itself. */
  help: string;
};

export type ProfileDefinition = {
  fields: FieldDef[];
  channels: Record<Channel, Requirement>;
  /** Receipt upload. Treated as off while private file storage is not connected. */
  upload: Requirement;
  /**
   * `any`: one completed route is enough (the form, or opening one channel).
   * `all`: the form, if it asks for anything, and every required channel.
   */
  rule: 'any' | 'all';
  instructions: string;
  /** Hours the buyer has to submit. 0 means no limit beyond the order's own. */
  expiryHours: number;
  /** Prefilled WhatsApp / email / Telegram text. Blank uses the store message. */
  messageTemplate: string;
};

export const FIELD_LABELS: Record<FieldType, string> = {
  reference: 'Payment reference',
  txid: 'Transaction ID (crypto)',
  text: 'Text',
  email: 'Email',
  phone: 'Phone number',
  date: 'Payment date',
  amount: 'Amount paid',
  instructions: 'Instructions (no input)',
};

export const LIMITS = { fields: 8, label: 80, help: 300, instructions: 1500, template: 600, value: 500, maxExpiryHours: 720 } as const;

const REQUIREMENTS: readonly Requirement[] = ['off', 'optional', 'required'];

function str(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/\r\n/g, '\n').trim().slice(0, max) : '';
}

function slug(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30) || 'field';
}

/** Read whatever is stored and return a definition that is always safe to render. */
export function parseDefinition(raw: unknown): ProfileDefinition {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const ch = o.channels && typeof o.channels === 'object' ? (o.channels as Record<string, unknown>) : {};
  const req = (v: unknown): Requirement => (REQUIREMENTS.includes(v as Requirement) ? (v as Requirement) : 'off');

  const used = new Set<string>();
  const fields: FieldDef[] = [];
  for (const item of Array.isArray(o.fields) ? o.fields : []) {
    if (!item || typeof item !== 'object' || fields.length >= LIMITS.fields) continue;
    const f = item as Record<string, unknown>;
    const type = FIELD_TYPES.includes(f.type as FieldType) ? (f.type as FieldType) : 'text';
    const label = str(f.label, LIMITS.label) || FIELD_LABELS[type];
    let key = str(f.key, 40).replace(/[^a-z0-9_]/g, '') || slug(label);
    for (let n = 2; used.has(key); n++) key = `${slug(label)}_${n}`;
    used.add(key);
    fields.push({
      key,
      label,
      type,
      required: type === 'instructions' ? false : f.required === true,
      help: str(f.help, type === 'instructions' ? LIMITS.instructions : LIMITS.help),
    });
  }

  const hours = Math.round(Number(o.expiryHours));
  return {
    fields,
    channels: { whatsapp: req(ch.whatsapp), email: req(ch.email), telegram: req(ch.telegram) },
    upload: req(o.upload),
    rule: o.rule === 'all' ? 'all' : 'any',
    instructions: str(o.instructions, LIMITS.instructions),
    expiryHours: Number.isFinite(hours) ? Math.min(LIMITS.maxExpiryHours, Math.max(0, hours)) : 0,
    messageTemplate: str(o.messageTemplate, LIMITS.template),
  };
}

const CRYPTO_RAILS = new Set(['crypto', 'bc_paypal', 'bc_cashapp']);

/** The label the old single reference box used, kept so defaults read the same. */
export function referenceLabel(methodKey: string): string {
  const map: Record<string, string> = {
    crypto: 'Transaction ID (TXID)',
    bc_paypal: 'Transaction ID (TXID)',
    bc_cashapp: 'Transaction ID (TXID)',
    bank_transfer: 'Transfer reference or memo',
    western_union: 'MTCN (10-digit tracking number)',
    paypal_ff: 'PayPal transaction ID',
    amazon_giftcard: 'Gift card code reference',
  };
  return map[methodKey] ?? 'Payment reference';
}

/** Rails where a reference is the only way to match the money to the order. */
export function referenceRequired(methodKey: string): boolean {
  return ['crypto', 'bc_paypal', 'bc_cashapp', 'bank_transfer', 'western_union'].includes(methodKey);
}

/**
 * The profile a method has before the merchant configures one: exactly what
 * the store-wide confirmation settings already showed, so nothing changes for
 * a buyer until the merchant saves something new.
 */
export function defaultDefinition(input: {
  methodKey: string;
  storeChannels: unknown;
  telegram: string | null;
  manualRequireReference?: boolean;
}): ProfileDefinition {
  const store = parseConfirmChannels(input.storeChannels);
  const required = input.manualRequireReference ?? referenceRequired(input.methodKey);
  return parseDefinition({
    fields: store.txid
      ? [
          {
            key: 'reference',
            label: referenceLabel(input.methodKey),
            type: CRYPTO_RAILS.has(input.methodKey) ? 'txid' : 'reference',
            required,
          },
        ]
      : [],
    channels: {
      whatsapp: store.whatsapp ? 'optional' : 'off',
      email: store.email ? 'optional' : 'off',
      telegram: input.telegram ? 'optional' : 'off',
    },
    rule: 'any',
  });
}

/** Fields the buyer types into, as opposed to text shown to them. */
export function inputFields(def: ProfileDefinition): FieldDef[] {
  return def.fields.filter((f) => f.type !== 'instructions');
}

export type FieldValues = Record<string, string>;
export type ValidationResult = { ok: true; values: { field: FieldDef; value: string }[] } | { ok: false; errors: Record<string, string> };

/** Check what a buyer typed against the profile. Format checks only: nothing here is proof of payment. */
export function validateSubmission(def: ProfileDefinition, raw: FieldValues): ValidationResult {
  const errors: Record<string, string> = {};
  const values: { field: FieldDef; value: string }[] = [];
  for (const field of inputFields(def)) {
    const value = String(raw[field.key] ?? '').trim().slice(0, LIMITS.value);
    if (!value) {
      if (field.required) errors[field.key] = `${field.label} is required.`;
      continue;
    }
    const problem = fieldProblem(field, value);
    if (problem) errors[field.key] = problem;
    else values.push({ field, value: field.type === 'txid' ? cleanTxid(value) ?? value : value });
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, values };
}

function fieldProblem(field: FieldDef, value: string): string | null {
  switch (field.type) {
    case 'txid':
      if (cleanTxid(value)) return null;
      return /^[A-Z0-9]{16}$/.test(value)
        ? 'That looks like your Payment ID. The transaction ID is a longer code: your wallet or exchange shows it after you send.'
        : 'That does not look like a transaction ID. Paste the full hash from your wallet.';
    case 'reference':
      return value.length >= 3 && value.length <= 120 ? null : 'Enter the reference shown on your receipt.';
    case 'email':
      return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value) ? null : 'Enter a valid email address.';
    case 'phone': {
      const digits = value.replace(/\D/g, '');
      return digits.length >= 6 && digits.length <= 16 && /^[+\d\s().-]+$/.test(value) ? null : 'Enter a valid phone number.';
    }
    case 'date': {
      const time = Date.parse(`${value}T00:00:00Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(time)) return 'Enter the date as YYYY-MM-DD.';
      return time > Date.now() + 86_400_000 ? 'That date is in the future.' : null;
    }
    case 'amount': {
      const n = Number(value.replace(',', '.'));
      return Number.isFinite(n) && n > 0 ? null : 'Enter the amount you paid, as a number.';
    }
    default:
      return null;
  }
}

/**
 * Whether the buyer has done enough for the merchant to review. A channel
 * counts once opened, because that is all a link can ever tell us.
 */
/** Whether the buyer has a form to send: fields to fill in, or a receipt to attach. */
export function asksForForm(def: ProfileDefinition): boolean {
  return inputFields(def).length > 0 || def.upload !== 'off';
}

/** The rules with the upload switched off, for when storage is not connected. */
export function withoutUpload(def: ProfileDefinition): ProfileDefinition {
  return def.upload === 'off' ? def : { ...def, upload: 'off' };
}

export function isComplete(def: ProfileDefinition, state: { formSubmitted: boolean; channelsOpened: string[] }): boolean {
  const asksForInput = asksForForm(def);
  const enabled = CHANNELS.filter((c) => def.channels[c] !== 'off');
  if (def.rule === 'any') {
    return state.formSubmitted || enabled.some((c) => state.channelsOpened.includes(c));
  }
  const required = CHANNELS.filter((c) => def.channels[c] === 'required');
  const formDone = !asksForInput || state.formSubmitted;
  const channelsDone = required.every((c) => state.channelsOpened.includes(c));
  // `all` with nothing required anywhere would complete on nothing at all.
  if (!asksForInput && !required.length) return enabled.some((c) => state.channelsOpened.includes(c));
  return formDone && channelsDone;
}

/** A profile must leave the buyer at least one way to confirm. */
export function definitionProblem(def: ProfileDefinition): string | null {
  const channels = CHANNELS.filter((c) => def.channels[c] !== 'off');
  if (!asksForForm(def) && !channels.length) {
    return 'Leave the buyer at least one way to confirm: a form field, a receipt upload or a channel.';
  }
  return null;
}

// ---------------------------------------------------------------- Payment ID

/** No 0/O or 1/I: buyers read these out loud and type them from screenshots. */
const PAYMENT_ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function newPaymentId(): string {
  let out = '';
  for (let i = 0; i < 16; i++) out += PAYMENT_ID_ALPHABET[randomInt(PAYMENT_ID_ALPHABET.length)];
  return out;
}

export function isPaymentId(value: string): boolean {
  return /^[A-HJ-NP-Z2-9]{16}$/.test(value);
}

export const STATUS_LABELS = {
  NOT_REQUIRED: 'Not required',
  AWAITING_SUBMISSION: 'Awaiting confirmation',
  SUBMITTED: 'Submitted',
  UNDER_REVIEW: 'Under review',
  INFO_REQUESTED: 'More information requested',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  EXPIRED: 'Expired',
} as const;
