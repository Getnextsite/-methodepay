import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { originHere } from '@/lib/domains/origin';
import { readLinkToken, startBuyerSession } from '@/lib/buyer-session';

export const dynamic = 'force-dynamic';

/** The link from the sign-in email: turn it into a portal session. */
export async function GET(request: Request, props: { params: Promise<{ account: string }> }) {
  const params = await props.params;
  const url = new URL(request.url);
  const token = url.searchParams.get('token') ?? '';
  const store = await prisma.account.findUnique({ where: { slug: params.account }, select: { id: true, slug: true } });
  const claim = readLinkToken(token);

  const home = store ? await originHere(store.id) : url.origin;
  if (!store || !claim || claim.accountId !== store.id) {
    return NextResponse.redirect(new URL(`/my/${params.account}?expired=1`, home));
  }
  await startBuyerSession(store.id, claim.email, '*');
  return NextResponse.redirect(new URL(`/my/${store.slug}`, home));
}
