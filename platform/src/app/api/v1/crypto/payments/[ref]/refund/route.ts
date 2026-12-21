import { prisma } from '@/lib/db';
import { apiError, authenticateApiRequest, hasScope } from '@/lib/api-keys';
import { checkRefundRules } from '@/lib/fraud/assess';
import { cryptoPaymentOf } from '@/lib/orbit/api';
import { recordCryptoRefund } from '@/lib/orbit/refunds';

export const dynamic = 'force-dynamic';

/**
 * Record a crypto refund you sent from your own wallet. MethodePay checks the
 * transaction on the blockchain first and refuses anything it cannot see go to
 * that address. It never sends money itself.
 */
export async function POST(request: Request, props: { params: Promise<{ ref: string }> }) {
  const params = await props.params;
  const caller = await authenticateApiRequest(request);
  if (!caller) return apiError('Invalid or missing API key.', 401, 'unauthorized');
  if (!hasScope(caller, 'write')) return apiError('This key is read-only.', 403, 'forbidden');

  const body = (await request.json().catch(() => ({}))) as { txid?: unknown; to?: unknown; whole_order?: unknown; reason?: unknown; notify?: unknown; override?: unknown };
  if (typeof body.txid !== 'string' || typeof body.to !== 'string') return apiError('txid and to are required.', 400, 'bad_request');
  const order = await prisma.order.findFirst({ where: { ref: params.ref.toUpperCase(), accountId: caller.accountId } });
  if (!order) return apiError('No order with that reference.', 404, 'not_found');

  const whole = body.whole_order !== false;
  if (whole && order.status === 'PAID' && body.override !== true) {
    const blockers = await checkRefundRules(order);
    if (blockers.length) return apiError(`${blockers.join(' ')} Send "override": true to refund anyway.`, 409, 'refund_rule');
  }
  const r = await recordCryptoRefund(caller.accountId, order.id, {
    txid: body.txid,
    to: body.to,
    wholeOrder: whole,
    actor: `api:${caller.keyId.slice(0, 8)}`,
    reason: typeof body.reason === 'string' ? body.reason : '',
    notify: body.notify !== false,
  });
  if ('error' in r) return apiError(r.error, 422, 'refund_not_verified');
  return Response.json({ data: { order_id: order.id, ...(await cryptoPaymentOf(order.id)) }, already_recorded: Boolean(r.already) });
}
