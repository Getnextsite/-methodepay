import type { Metadata } from 'next';
import Link from 'next/link';
import { requireTenant } from '@/lib/tenancy';
import { prisma } from '@/lib/db';
import { env } from '@/lib/env';
import { EmptyState, PageHeader } from '@/components/ui';
import { EmbedBuilder } from './builder';

export const metadata: Metadata = { title: 'Website embed' };
export const dynamic = 'force-dynamic';

export default async function EmbedPage(props: { searchParams: Promise<{ product?: string }> }) {
  const { product: wanted } = await props.searchParams;
  const { account } = await requireTenant();
  const [products, profile] = await Promise.all([
    prisma.product.findMany({
      where: { accountId: account.id, active: true, linkOnly: false },
      orderBy: { createdAt: 'desc' },
      select: { id: true, name: true, slug: true },
    }),
    prisma.checkoutProfile.findUnique({ where: { accountId: account.id }, select: { colorPrimary: true } }),
  ]);

  return (
    <>
      <PageHeader title="Website embed" description="Sell from your own website: WordPress, Elementor, Shopify, Wix or plain HTML. Choose, copy, paste." />
      {products.length ? (
        <EmbedBuilder
          products={products.map((p) => ({ id: p.id, name: p.name, url: `${env.checkoutUrl}/c/${account.slug}/${p.slug}` }))}
          first={products.some((p) => p.id === wanted) ? wanted! : products[0].id}
          color={profile?.colorPrimary ?? '#0f3b33'}
        />
      ) : (
        <EmptyState
          title="No active products yet"
          description="Add a product first. Its checkout can then go on your website."
          action={
            <Link href="/dashboard/products/new" className="btn-primary">
              Add a product
            </Link>
          }
        />
      )}
    </>
  );
}
