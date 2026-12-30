import { NextResponse } from 'next/server';
import { DEMO_SECONDS, DEMO_TOKEN_MAX, demoOf, knownMethods, sealDemo } from '@/lib/demo-link';
import { env } from '@/lib/env';
import { requestOrigin } from '@/lib/fraud/assess';
import { DRAFT_MAX, readLinkDraft } from '@/lib/link-draft';
import { TOO_MANY, tooMany } from '@/lib/throttle';

export const dynamic = 'force-dynamic';

// The form is on the website, which is another host. No cookies are involved.
const open = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'POST' };
const say = (body: object, status = 200) => NextResponse.json(body, { status, headers: open });

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: open });
}

/** Makes the short demo link from the website's first section. Payout and alert details never come here. */
export async function POST(request: Request) {
  const raw = await request.text().catch(() => '');
  if (raw.length > DRAFT_MAX) return say({ error: 'Those details are too long.' }, 400);
  const { draft, error } = readLinkDraft(raw);
  if (!draft) return say({ error }, 400);
  const methods = knownMethods(draft.methods);
  if (draft.methods.length > 0 && methods.length === 0 && !draft.methods.some((m) => knownMethods([m]).length)) return say({ error: 'Pick at least one payment method.' }, 400);
  if (await tooMany('demo-link', requestOrigin(request).ip, 30, 10)) return say({ error: TOO_MANY }, 429);

  const { token } = sealDemo({ ...demoOf(draft), methods });
  if (token.length > DEMO_TOKEN_MAX) return say({ error: 'That is more text than a demo link can hold. Shorten the description or your questions.' }, 400);
  return say({ url: `${env.checkoutUrl}/try/${token}`, seconds: DEMO_SECONDS });
}
