import { safeHref } from '../safe-href';

/**
 * Questions a store adds to its own checkout. Pure: used by the editor, the
 * checkout page and the route that takes the order.
 */

export const FIELD_TYPES = ['text', 'textarea', 'select', 'radio', 'checkbox', 'checkboxes'] as const;
export type FieldType = (typeof FIELD_TYPES)[number];
export type CustomField = {
  /** Stable, so an answer keeps its question when the list is reordered. */
  id: string;
  label: string;
  type: FieldType;
  required: boolean;
  options: string[];
  help: string;
  /** For a checkbox such as "I accept the terms": the page it is about. */
  link: string;
};

export const MAX_FIELDS = 15;
const MAX_OPTIONS = 30;
const MAX_ANSWER = 500;

export const hasOptions = (type: string) => type === 'select' || type === 'radio' || type === 'checkboxes';

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

function optionsOf(value: unknown): string[] {
  const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[\n,]/) : [];
  return [...new Set(list.map((o) => text(String(o), 100)).filter(Boolean))].slice(0, MAX_OPTIONS);
}

/** What is stored, as the checkout needs it. Anything unusable is left out. */
export function readCustomFields(value: unknown): CustomField[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap((raw, index): CustomField[] => {
    if (typeof raw !== 'object' || raw === null) return [];
    const f = raw as Record<string, unknown>;
    const label = text(f.label, 200);
    if (!label || f.type === 'hidden') return [];
    const type = FIELD_TYPES.find((t) => t === f.type) ?? 'text';
    const options = hasOptions(type) ? optionsOf(f.options) : [];
    if (hasOptions(type) && !options.length) return [];
    let id = /^[a-z0-9]{1,16}$/.test(String(f.id ?? '')) ? String(f.id) : String(index);
    while (seen.has(id)) id += 'x';
    seen.add(id);
    return [{ id, label, type, required: Boolean(f.required), options, help: text(f.help, 200), link: type === 'checkbox' ? (safeHref(text(f.link, 500)) ?? '') : '' }];
  }).slice(0, MAX_FIELDS);
}

/** The editor's list, checked before it is stored. */
export function parseFieldEditor(json: string): { fields: CustomField[]; error?: string } {
  let list: unknown;
  try {
    list = JSON.parse(json);
  } catch {
    return { fields: [], error: 'Your own fields could not be read. Reload the page and try again.' };
  }
  if (!Array.isArray(list)) return { fields: [], error: 'Your own fields could not be read. Reload the page and try again.' };
  if (list.length > MAX_FIELDS) return { fields: [], error: `You can add up to ${MAX_FIELDS} fields.` };
  const labels = new Set<string>();
  for (const f of list as Record<string, unknown>[]) {
    const label = text(f?.label, 200);
    if (!label) return { fields: [], error: 'One of your own fields has no label. Name it or remove it.' };
    // Answers are shown on the order under the label, so two alike would hide one.
    if (labels.has(label.toLowerCase())) return { fields: [], error: `Two of your own fields are called "${label}". Give each its own label.` };
    labels.add(label.toLowerCase());
    if (hasOptions(String(f.type)) && !optionsOf(f.options).length) return { fields: [], error: `"${label}" has no choices yet. Add at least one.` };
    const link = text(f.link, 500);
    if (f.type === 'checkbox' && link && !safeHref(link)) return { fields: [], error: `The link on "${label}" must start with https://.` };
  }
  return { fields: readCustomFields(list) };
}

/** Checks a buyer's answers against the store's questions. Keyed by label, for the order. */
export function answersFrom(
  fields: CustomField[],
  body: Record<string, unknown>,
  enforce = true,
): { answers: Record<string, string>; error?: string } {
  const answers: Record<string, string> = {};
  for (const f of fields) {
    const raw = body[`custom_${f.id}`];
    let given = (Array.isArray(raw) ? raw : [raw]).filter((v): v is string => typeof v === 'string').map((v) => v.trim()).filter(Boolean);
    if (hasOptions(f.type)) {
      if (given.some((v) => !f.options.includes(v))) return { answers, error: `Choose one of the listed answers for "${f.label}".` };
      if (f.type !== 'checkboxes') given = given.slice(0, 1);
    } else if (f.type === 'checkbox') {
      given = given.length ? ['Yes'] : [];
    } else {
      given = given.slice(0, 1);
    }
    const answer = [...new Set(given)].join(', ').slice(0, hasOptions(f.type) ? 4000 : MAX_ANSWER);
    if (answer) answers[f.label] = answer;
    else if (f.required && enforce) {
      return { answers, error: f.type === 'checkbox' ? `Please tick "${f.label}" to continue.` : `Please fill in "${f.label}".` };
    }
  }
  return { answers };
}

const BUILT_IN: Record<string, [string, string]> = {
  phone: ['buyerPhone', 'Phone'],
  country: ['buyerCountry', 'Country'],
  address1: ['buyerAddress1', 'Address'],
  address2: ['buyerAddress2', 'Address line 2'],
  city: ['buyerCity', 'City'],
  state: ['buyerState', 'State / region'],
  postalCode: ['buyerPostalCode', 'Postal code'],
  company: ['buyerCompany', 'Company'],
  note: ['buyerNote', 'Order note'],
};

/** The label of the first standard field this store requires and the buyer left empty. */
export function missingBuyerField(visibility: Record<string, string>, body: Record<string, unknown>, shipping: boolean): string | null {
  for (const [key, [name, label]] of Object.entries(BUILT_IN)) {
    const needed = visibility[key] === 'required' || (shipping && ['address1', 'city', 'postalCode', 'country'].includes(key));
    if (needed && !String(body[name] ?? '').trim()) return label;
  }
  return null;
}
