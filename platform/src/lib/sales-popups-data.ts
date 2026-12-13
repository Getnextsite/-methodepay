import 'server-only';
import { prisma } from './db';
import { POPUP_LIMITS, buildPopups, parseSalesPopups, type PopupItem, type RealSale, type SalesPopupSettings } from './sales-popups';

/**
 * Orders that count as a sale worth showing: paid and still paid, first-time
 * rather than a renewal, not placed by the store's own team, and not for a
 * payment-link product, whose name was only ever meant for one customer.
 */
export async function realSales(accountId: string, settings: SalesPopupSettings, now = new Date()): Promise<RealSale[]> {
  const team = await prisma.membership.findMany({
    where: { accountId },
    select: { user: { select: { email: true } } },
  });
  const events = await prisma.orderEvent.findMany({
    where: {
      type: 'paid',
      createdAt: { gte: new Date(now.getTime() - settings.windowDays * 86_400_000) },
      order: {
        accountId,
        status: 'PAID',
        renewalOfId: null,
        buyerEmail: { notIn: team.map((m) => m.user.email), mode: 'insensitive' },
        product: { linkOnly: false },
      },
    },
    orderBy: { createdAt: 'desc' },
    distinct: ['orderId'],
    take: Math.max(POPUP_LIMITS.sales, settings.minSales),
    select: {
      createdAt: true,
      order: { select: { buyerCountry: true, product: { select: { name: true } } } },
    },
  });
  return events.map((e) => ({ product: e.order.product.name, country: e.order.buyerCountry, paidAt: e.createdAt }));
}

/** Popups for a checkout page. Decoration only, so a failure shows none. */
export async function loadPopups(
  accountId: string,
  raw: unknown,
): Promise<{ settings: SalesPopupSettings; items: PopupItem[] } | null> {
  const settings = parseSalesPopups(raw);
  if (!settings.enabled) return null;
  const now = new Date();
  let sales: RealSale[] = [];
  if (settings.showSales) {
    try {
      sales = await realSales(accountId, settings, now);
    } catch (error) {
      console.error('[popups] could not read recent sales', error);
    }
  }
  const items = buildPopups(settings, sales, now);
  return items.length ? { settings, items } : null;
}
