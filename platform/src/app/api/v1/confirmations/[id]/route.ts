import { prisma } from '@/lib/db';
import { apiError, authenticateApiRequest } from '@/lib/api-keys';
import { serializeConfirmation } from '@/lib/confirmation/serialize';

export const dynamic = 'force-dynamic';

/** GET /api/v1/confirmations/:id — accepts the confirmation id or the Payment ID. */
export async function GET(request: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const caller = await authenticateApiRequest(request);
  if (!caller) return apiError('Invalid or missing API key.', 401, 'unauthorized');
  const c = await prisma.paymentConfirmation.findFirst({
    where: { accountId: caller.accountId, OR: [{ id: params.id }, { order: { paymentId: params.id.toUpperCase() } }] },
    include: {
      fields: { orderBy: [{ submission: 'asc' }, { createdAt: 'asc' }] },
      files: { where: { submission: { gt: 0 } }, orderBy: [{ submission: 'asc' }, { createdAt: 'asc' }] },
      order: { select: { paymentId: true, ref: true, status: true, amountCents: true, currency: true, paymentMethod: true, buyerName: true, buyerEmail: true, paymentReference: true } },
    },
  });
  if (!c) return apiError('No confirmation with that id.', 404, 'not_found');
  return Response.json({ data: serializeConfirmation(c) });
}
