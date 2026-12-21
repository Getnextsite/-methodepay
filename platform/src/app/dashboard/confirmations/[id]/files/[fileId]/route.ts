import { requireTenant } from '@/lib/tenancy';
import { prisma } from '@/lib/db';
import { receiptResponse } from '@/lib/confirmation/serve-file';

export const dynamic = 'force-dynamic';

/** A receipt, for the signed-in team of the store it belongs to. */
export async function GET(
  request: Request,
  props: { params: Promise<{ id: string; fileId: string }> }
) {
  const params = await props.params;
  const { account } = await requireTenant();
  const owns = await prisma.paymentConfirmation.findFirst({ where: { id: params.id, accountId: account.id }, select: { id: true } });
  if (!owns) return new Response('Not found', { status: 404 });
  const file = await prisma.paymentConfirmationFile.findFirst({ where: { id: params.fileId, confirmationId: owns.id }, select: { id: true } });
  if (!file) return new Response('Not found', { status: 404 });
  return receiptResponse(file.id, account.id, new URL(request.url).searchParams.has('download'));
}
