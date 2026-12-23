import { loadAds } from '@/lib/ads/data';
import { adItem, type AdEvent } from '@/lib/ads/settings';
import { fromCents } from '@/lib/money';
import { AdFrame } from './ad-frame';

/** Tells the store's ad accounts about one step. Renders nothing for a store without any. */
export async function AdTracking({
  account,
  name,
  id,
  amountCents,
  currency,
  product,
  embedded = false,
}: {
  account: { id: string; slug: string };
  name: AdEvent['name'];
  id: string;
  amountCents: number;
  currency: string;
  product: { id: string; name: string; linkOnly?: boolean };
  embedded?: boolean;
}) {
  const ads = await loadAds(account.id);
  if (!ads) return null;
  return (
    <AdFrame
      store={account.slug}
      askConsent={ads.askConsent}
      embedded={embedded}
      event={{ name, id, value: Number(fromCents(amountCents, currency)), currency, ...adItem(product) }}
    />
  );
}
