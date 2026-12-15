import type { ConfirmationStatus } from '@prisma/client';
import { prisma } from '@/lib/db';
import { apiError, authenticateApiRequest } from '@/lib/api-keys';
import { expireOverdue } from '@/lib/confirmation/service';
import { serializeConfirmation } from '@/lib/confirmation/serialize';

export const dynamic = 'force-dynamic';

const STATUSES: ConfirmationStatus[] = ['AWAITING_SUBMISSION', 'SUBMITTED', 'UNDER_REVIEW', 'INFO_REQUESTED', 'APPROVED', 'REJECTED', 'EXPIRED'];
const ORDER = { paymentId: true, ref: true, status: true, amountCents: true, currency: true, paymentMethod: true, buyerName: true, buyerEmail: true, paymentReference: true } as const;

/** GET /api/v1/confirmations?status=SUBMITTED&limit=50&cursor=<id> */
export async function GET(request: Request) {
  const caller = await authenticateApiRequest(request);
  if (!caller) return apiError('Invalid or missing API key.', 401, 'unauthorized');
  const url = new URL(request.url);
  const status = url.searchParams.get('status')?.toUpperCase() as ConfirmationStatus | undefined;
  if (status && !STATUSES.includes(status)) return apiError(`status must be one of ${STATUSES.join(', ')}.`, 400);
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 50));
  const cursor = url.searchParams.get('cursor');

  await expireOverdue(caller.accountId);
  const rows = await prisma.paymentConfirmation.findMany({
    where: { accountId: caller.accountId, ...(status ? { status } : {}) },
    orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    include: { order: { select: ORDER } },
  });
  const page = rows.slice(0, limit);
  return Response.json({ data: page.map(serializeConfirmation), next_cursor: rows.length > limit ? page[page.length - 1].id : null });
}
