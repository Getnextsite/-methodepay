import 'server-only';
import { prisma } from './db';
import { knownMethods } from './demo-link';
import { configIsReady, prepareConfigForStorage, readConfig } from './gateway/config';
import { METHOD_DEFINITIONS } from './gateway/registry';
import { asHtml, lookOf, visibilityOf, type LinkDraft } from './link-draft';
import { readPhoto, saveProductPhoto } from './product-images';
import { replaceAddresses } from './orbit/addresses';
import { createPaymentLink } from './payment-links';

/** What a method needs to take money that the visitor already gave us, or null when setup is still to do. */
function configFor(key: string, { payout, whatsapp }: LinkDraft): Record<string, string> | null {
  if (key === 'whatsapp') return whatsapp ? { number: whatsapp } : null;
  if (!payout) return null;
  if (key === 'crypto') return {};
  // On-ramps pay out in USDC on Polygon, and only there.
  if (key === 'onramppay' || key.startsWith('op_')) return payout.coin === 'USDC' && payout.network === 'Polygon' ? { wallet: payout.address } : null;
  if (key === 'bc_paypal' || key === 'bc_cashapp') return payout.coin === 'BTC' ? { wallet: payout.address } : null;
  return null;
}

/** Saves what the visitor set up on the website into their new store. */
async function applySetup(actor: { accountId: string; email: string }, draft: LinkDraft) {
  const { accountId } = actor;
  const { payout, whatsapp, email, telegram } = draft;
  if (payout) await replaceAddresses(actor, [{ coin: payout.coin, network: payout.network, address: payout.address }]);
  if (whatsapp || email || telegram) {
    await prisma.notificationSettings.update({
      where: { accountId },
      data: { ...(whatsapp ? { confirmWhatsapp: whatsapp } : {}), ...(email ? { notifyEmails: [email] } : {}), ...(telegram ? { telegramChatId: telegram } : {}) },
    });
  }
  await prisma.checkoutProfile.update({
    where: { accountId },
    data: { design: draft.design, ...lookOf(draft), fieldVisibility: visibilityOf(draft), customFields: draft.questions },
  });

  const wanted = knownMethods(draft.methods);
  for (const { key } of METHOD_DEFINITIONS) {
    const known = wanted.length === 0 || wanted.includes(key) ? configFor(key, draft) : null;
    if (!known) continue;
    const config = prepareConfigForStorage(key, { ...readConfig(null, key), ...known }, null);
    const enabled = key === 'crypto' || configIsReady(key, config);
    await prisma.paymentMethodConfig.upsert({
      where: { accountId_key: { accountId, key } },
      create: { accountId, key, enabled, config: config as object },
      update: { enabled, config: config as object },
    });
  }
}

/** Saves the setup made on the website, then opens the link. Returns its id. */
export async function openFirstLink(actor: { accountId: string; email: string }, draft: LinkDraft): Promise<string> {
  const { accountId } = actor;
  await applySetup(actor, draft);

  const link = await createPaymentLink(accountId, {
    title: draft.title,
    description: draft.description || null,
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
  if (draft.description) await prisma.product.update({ where: { id: link.productId }, data: { description: asHtml(draft.description) } });
  const photo = draft.image ? readPhoto(draft.image) : null;
  if (photo) await saveProductPhoto(link.productId, photo);
  return link.id;
}
