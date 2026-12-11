/** Shapes the checkout profile's stored JSON into what the checkout form expects. */

export function asRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, String(v)]),
  );
}

export function readCustomFields(
  value: unknown,
): { label: string; type: string; required: boolean; options: string[] }[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((f): f is Record<string, unknown> => typeof f === 'object' && f !== null)
    .filter((f) => typeof f.label === 'string' && f.label.trim() !== '' && f.type !== 'hidden')
    .map((f) => ({
      label: String(f.label),
      type: typeof f.type === 'string' ? f.type : 'text',
      required: Boolean(f.required),
      options:
        typeof f.options === 'string'
          ? f.options.split(',').map((o) => o.trim()).filter(Boolean)
          : Array.isArray(f.options)
            ? f.options.map(String)
            : [],
    }));
}
