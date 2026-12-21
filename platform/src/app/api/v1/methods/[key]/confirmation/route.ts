import { apiError, authenticateApiRequest, hasScope } from '@/lib/api-keys';
import { ConfirmationError, currentDefinition, saveProfile } from '@/lib/confirmation/service';
import { methodKeyAllowed } from '@/app/dashboard/confirmations/method-key';

export const dynamic = 'force-dynamic';

/** GET /api/v1/methods/:key/confirmation — the rules new payments on this method use. */
export async function GET(request: Request, props: { params: Promise<{ key: string }> }) {
  const params = await props.params;
  const caller = await authenticateApiRequest(request);
  if (!caller) return apiError('Invalid or missing API key.', 401, 'unauthorized');
  if (!methodKeyAllowed(params.key)) return apiError('That method does not take manual confirmations.', 404, 'not_found');
  const { definition, version } = await currentDefinition(caller.accountId, params.key);
  return Response.json({ data: { method: params.key, version, uses_store_defaults: version === 0, rules: definition } });
}

/** PUT /api/v1/methods/:key/confirmation — save a new version. Body: the rules object. */
export async function PUT(request: Request, props: { params: Promise<{ key: string }> }) {
  const params = await props.params;
  const caller = await authenticateApiRequest(request);
  if (!caller) return apiError('Invalid or missing API key.', 401, 'unauthorized');
  if (!hasScope(caller, 'write')) return apiError('This key is read-only.', 403, 'forbidden');
  if (!methodKeyAllowed(params.key)) return apiError('That method does not take manual confirmations.', 404, 'not_found');
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return apiError('Send the rules as a JSON object.', 400);
  try {
    const result = await saveProfile(caller.accountId, params.key, body, `api:${caller.keyId.slice(0, 8)}`);
    const { definition } = await currentDefinition(caller.accountId, params.key);
    return Response.json({ data: { method: params.key, version: result.version, changed: result.changed, rules: definition } });
  } catch (error) {
    if (error instanceof ConfirmationError) return apiError(error.message, 422, 'invalid_rules');
    throw error;
  }
}
