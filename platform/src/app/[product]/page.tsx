import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { storeOnThisHost } from '@/lib/domains/origin';
import CheckoutPage, { generateMetadata as checkoutMetadata } from '../c/[account]/[product]/page';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ product: string }>; searchParams?: Promise<{ embed?: string; design?: string; from?: string; coupon?: string }> };

/** pay.yourstore.com/product: the same checkout, on a store's own domain only. */
async function full(props: Props) {
  const store = await storeOnThisHost();
  return store ? { account: store.slug, product: (await props.params).product } : null;
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const params = await full(props);
  return params ? checkoutMetadata({ params: Promise.resolve(params) }) : { title: 'Not found' };
}

export default async function ShortCheckoutPage(props: Props) {
  const params = await full(props);
  if (!params) notFound();
  return CheckoutPage({ params: Promise.resolve(params), searchParams: props.searchParams });
}
