/**
 * Sales popups shown on the checkout (CheckoutProfile.salesPopups).
 *
 * Two sources and no third: messages the merchant wrote, and orders that were
 * really paid. There is deliberately no way to enter a made-up purchase here —
 * inventing sales to push a buyer is an unlawful practice in most places our
 * merchants sell, and it is their payment accounts that would pay for it.
 */
export type SalesPopupSettings = {
  enabled: boolean;
  showSales: boolean;
  showCountry: boolean;
  /** Recent sales stay hidden until this many real ones exist. */
  minSales: number;
  windowDays: number;
  messages: string[];
  position: 'left' | 'right';
  delaySeconds: number;
  gapSeconds: number;
  /** Blank follows the checkout's own colour. */
  accent: string;
};

export type PopupItem = { kind: 'message' | 'sale'; title: string; detail: string };

export const POPUP_LIMITS = { messages: 5, messageLength: 90, sales: 5, maxMinSales: 50 } as const;
export const POPUP_WINDOWS = [7, 30, 90] as const;

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  // Number('') is 0, which would turn a cleared field into the minimum.
  if (value === '' || value === null || value === undefined) return fallback;
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

export function parseSalesPopups(raw: unknown): SalesPopupSettings {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const windowDays = Number(o.windowDays);
  const accent = typeof o.accent === 'string' ? o.accent.trim().toLowerCase() : '';
  return {
    enabled: o.enabled === true,
    showSales: o.showSales !== false,
    showCountry: o.showCountry !== false,
    minSales: clamp(o.minSales, 1, POPUP_LIMITS.maxMinSales, 3),
    windowDays: (POPUP_WINDOWS as readonly number[]).includes(windowDays) ? windowDays : 30,
    messages: (Array.isArray(o.messages) ? o.messages : [])
      .filter((m): m is string => typeof m === 'string')
      .map((m) => m.replace(/\s+/g, ' ').trim().slice(0, POPUP_LIMITS.messageLength))
      .filter(Boolean)
      .slice(0, POPUP_LIMITS.messages),
    position: o.position === 'right' ? 'right' : 'left',
    delaySeconds: clamp(o.delaySeconds, 2, 60, 5),
    gapSeconds: clamp(o.gapSeconds, 5, 120, 12),
    accent: /^#[0-9a-f]{6}$/.test(accent) ? accent : '',
  };
}

/** Coarse on purpose: an exact minute helps single out who the buyer was. */
export function saleAge(paidAt: Date, now: Date): string {
  const hours = Math.floor((now.getTime() - paidAt.getTime()) / 3_600_000);
  if (hours < 1) return 'in the last hour';
  if (hours < 24) return hours === 1 ? '1 hour ago' : `${hours} hours ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}

export function countryName(code: string | null): string | null {
  const value = code?.trim().toUpperCase() ?? '';
  if (!/^[A-Z]{2}$/.test(value)) return null;
  try {
    const name = new Intl.DisplayNames(['en'], { type: 'region' }).of(value);
    return name && name !== value && name !== 'Unknown Region' ? name : null;
  } catch {
    return null;
  }
}

export type RealSale = { product: string; country: string | null; paidAt: Date };

/** What a buyer sees, in order: alternating messages and sales. */
export function buildPopups(settings: SalesPopupSettings, sales: RealSale[], now: Date): PopupItem[] {
  if (!settings.enabled) return [];
  const messages: PopupItem[] = settings.messages.map((title) => ({ kind: 'message', title, detail: '' }));
  const recent: PopupItem[] =
    settings.showSales && sales.length >= settings.minSales
      ? sales.slice(0, POPUP_LIMITS.sales).map((sale) => {
          const country = settings.showCountry ? countryName(sale.country) : null;
          return {
            kind: 'sale',
            title: `Someone${country ? ` in ${country}` : ''} bought ${sale.product}`,
            detail: saleAge(sale.paidAt, now),
          };
        })
      : [];

  const items: PopupItem[] = [];
  for (let i = 0; i < Math.max(messages.length, recent.length); i++) {
    if (recent[i]) items.push(recent[i]);
    if (messages[i]) items.push(messages[i]);
  }
  return items;
}
