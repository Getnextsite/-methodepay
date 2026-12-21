import { prisma } from '@/lib/db';
import { apiError, authenticateApiRequest } from '@/lib/api-keys';
import { receiptResponse } from '@/lib/confirmation/serve-file';

export const dynamic = 'force-dynamic';

/** GET /api/v1/confirmations/:id/files/:fileId — the receipt's bytes. */
export async function GET(
  request: Request,
  props: { params: Promise<{ id: string; fileId: string }> }
) {
  const params = await props.params;
  const caller = await authenticateApiRequest(request);
  if (!caller) return apiError('Invalid or missing API key.', 401, 'unauthorized');
  const file = await prisma.paymentConfirmationFile.findFirst({
    where: { id: params.fileId, accountId: caller.accountId, confirmationId: params.id },
    select: { id: true },
  });
  if (!file) return apiError('No such file.', 404, 'not_found');
  return receiptResponse(file.id, caller.accountId, true);
}
