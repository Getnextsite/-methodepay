import { prisma } from '@/lib/db';
import { bareHost } from '@/lib/domains/hostname';
import { answerFor } from '@/lib/domains/service';

export const dynamic = 'force-dynamic';

/** Answers on a store's own domain, so we can tell it really reaches this app. */
export async function POST(request: Request) {
  const question = (await request.text()).slice(0, 100);
  const row = await prisma.domain.findUnique({ where: { hostname: bareHost(request.headers.get('host')) }, select: { verifyToken: true } });
  return row ? new Response(answerFor(row.verifyToken, question)) : new Response('Not found', { status: 404 });
}
