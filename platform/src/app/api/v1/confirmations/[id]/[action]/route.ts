import { prisma } from '@/lib/db';
import { apiError, authenticateApiRequest, hasScope } from '@/lib/api-keys';
import { approve, ConfirmationError, reject, requestInformation } from '@/lib/confirmation/service';
import { serializeConfirmation } from '@/lib/confirmation/serialize';

export const dynamic = 'force-dynamic';

/**
 * POST /api/v1/confirmations/:id/approve | reject | request-information
 * Body: { "note": "..." } — required to reject or request information.
 * Approving marks the order paid; it is recorded against the API key.
 */
export async function POST(
  request: Request,
  props: { params: Promise<{ id: string; action: string }> }
) {
  const params = await props.params;
  const caller = await authenticateApiRequest(request);
  if (!caller) return apiError('Invalid or missing API key.', 401, 'unauthorized');
  if (!hasScope(caller, 'write')) return apiError('This key is read-only.', 403, 'forbidden');
  if (!['approve', 'reject', 'request-information'].includes(params.action)) return apiError('Unknown action.', 404, 'not_found');

  const body = (await request.json().catch(() => ({}))) as { note?: unknown };
  const note = typeof body.note === 'string' ? body.note : '';
  const actor = `api:${caller.keyId.slice(0, 8)}`;
  try {
    if (params.action === 'approve') await approve(params.id, caller.accountId, actor, note);
    else if (params.action === 'reject') await reject(params.id, caller.accountId, actor, note);
    else await requestInformation(params.id, caller.accountId, actor, note);
  } catch (error) {
    if (error instanceof ConfirmationError) return apiError(error.message, error.status, error.status === 404 ? 'not_found' : error.status === 409 ? 'conflict' : 'bad_request');
    throw error;
  }
  const c = await prisma.paymentConfirmation.findFirstOrThrow({
    where: { id: params.id, accountId: caller.accountId },
    include: { order: { select: { paymentId: true, ref: true, status: true, amountCents: true, currency: true, paymentMethod: true, buyerName: true, buyerEmail: true, paymentReference: true } } },
  });
  return Response.json({ data: serializeConfirmation(c) });
}
