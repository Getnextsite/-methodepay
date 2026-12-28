import 'server-only';
import { prisma } from './db';
import { knownMethods } from './demo-link';
import { configIsReady, prepareConfigForStorage, readConfig } from './gateway/config';
import type { LinkDraft } from './link-draft';
import { replaceAddresses } from './orbit/addresses';
import { createPaymentLink } from './payment-links';

async function receiveBy(actor: { accountId: string; email: string }, to: NonNullable<LinkDraft['to']>) {
  const { accountId } = actor;
  if (to.method === 'crypto') await replaceAddresses(actor, [{ coin: to.coin, network: to.network, address: to.address }]);
  else await prisma.notificationSettings.update({ where: { accountId }, data: { confirmWhatsapp: to.number } });

  const config = prepareConfigForStorage(to.method, { ...readConfig(null, to.method), ...(to.method === 'whatsapp' ? { number: to.number } : {}) }, null);
  const enabled = to.method === 'crypto' || configIsReady(to.method, config);
  await prisma.paymentMethodConfig.upsert({
    where: { accountId_key: { accountId, key: to.method } },
    create: { accountId, key: to.method, enabled, config: config as object },
    update: { enabled, config: config as object },
  });
}

/** Switches on the way to be paid that the new merchant chose, if any, then opens the link. Returns its id. */
export async function openFirstLink(actor: { accountId: string; email: string }, draft: LinkDraft): Promise<string> {
  const { accountId } = actor;
  if (draft.to) await receiveBy(actor, draft.to);

  const link = await createPaymentLink(accountId, {
    title: draft.title,
    description: null,
    amountCents: draft.amountCents,
    currency: draft.currency,
    methods: knownMethods(draft.methods),
    customerName: null,
    customerEmail: null,
    externalId: null,
    metadata: {},
    backUrl: null,
    singleUse: false,
    maxUses: null,
    expiresAt: null,
  });
  return link.id;
}
