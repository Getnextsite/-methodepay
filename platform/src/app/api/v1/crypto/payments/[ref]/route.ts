import { prisma } from '@/lib/db';
import { apiError, authenticateApiRequest } from '@/lib/api-keys';
import { cryptoPaymentOf } from '@/lib/orbit/api';

export const dynamic = 'force-dynamic';

/** The crypto payment of one order, by the order's reference. */
export async function GET(request: Request, props: { params: Promise<{ ref: string }> }) {
  const params = await props.params;
  const caller = await authenticateApiRequest(request);
  if (!caller) return apiError('Invalid or missing API key.', 401, 'unauthorized');

  const order = await prisma.order.findFirst({ where: { ref: params.ref.toUpperCase(), accountId: caller.accountId }, select: { id: true } });
  if (!order) return apiError('No order with that reference.', 404, 'not_found');
  return Response.json({ data: { order_id: order.id, ...(await cryptoPaymentOf(order.id)) } });
}
