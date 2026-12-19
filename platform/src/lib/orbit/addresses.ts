import 'server-only';
import type { Prisma, Wallet } from '@prisma/client';
import { auditRow, type AuditEntry } from '../audit';
import { networkInfo } from '../crypto-catalog';
import { prisma } from '../db';
import { env } from '../env';
import { loadMerchantContext } from '../gateway/context';
import { notifyMerchantAlert } from '../notifier';
import { canonicalAddress, shortAddress, strictAddressProblem } from './address';

/**
 * The merchant's payout addresses. A payout address decides where money goes,
 * so every change is written to the audit log in the same transaction and
 * announced to the store's owners.
 *
 * Addresses are retired, never deleted: an order placed while the old address
 * was on screen must still be recognised when its payment arrives.
 */

export const ADDRESS_LIMITS = { perNetwork: 10, perAccount: 100 };

export type Actor = { accountId: string; email: string };
export class AddressError extends Error {}

type Tx = Prisma.TransactionClient;
type Change = AuditEntry & { coin: string; network: string };

const netName = (coin: string, network: string) => networkInfo(coin, network)?.label ?? (network || coin);
const live = { retiredAt: null };

/** Every change to one store's addresses waits for the one before it. New orders do not. */
async function change<T>(actor: Actor, work: (tx: Tx, log: (c: Change) => void) => Promise<T>): Promise<T> {
  const changes: Change[] = [];
  const result = await prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM accounts WHERE id = ${actor.accountId} FOR NO KEY UPDATE`;
      const out = await work(tx, (c) => changes.push(c));
      if (changes.length) await tx.auditLog.createMany({ data: changes.map((c) => auditRow(actor.accountId, actor.email, c)) });
      return out;
    },
    { timeout: 20_000, maxWait: 10_000 },
  );
  const loud = changes.filter((c) => c.action !== 'address.label');
  if (loud.length) await announce(actor, loud).catch(() => false);
  return result;
}

async function announce(actor: Actor, changes: Change[]): Promise<void> {
  const owners = await prisma.membership.findMany({
    where: { accountId: actor.accountId, role: 'OWNER' },
    select: { user: { select: { email: true } } },
  });
  const ctx = await loadMerchantContext(actor.accountId);
  const more = changes.length > 1 ? ` and ${changes.length - 1} more` : '';
  await notifyMerchantAlert(
    ctx,
    // The address is in the subject because equal alerts are sent once an hour.
    `Payout address change: ${changes[0].note}${more}`,
    [
      ...changes.map((c) => c.note),
      `Changed by ${actor.email}.`,
      'If this was not you or your team, change the address back now and reset your passwords: payments go to the address shown at checkout.',
    ],
    { href: `${env.appUrl}/dashboard/wallets`, label: 'Check your addresses' },
    owners.map((o) => o.user.email),
  );
}

async function addIn(
  tx: Tx,
  log: (c: Change) => void,
  accountId: string,
  input: { coin: string; network: string; address: string; label?: string; sortOrder?: number; priority?: number; qrImageUrl?: string | null },
): Promise<{ wallet: Wallet; added: boolean }> {
  const { coin, network } = input;
  const address = canonicalAddress(input.address);

  const siblings = await tx.wallet.findMany({ where: { accountId, coin, network } });
  const same = siblings.find((w) => canonicalAddress(w.address) === address);
  if (same && !same.retiredAt && same.active) return { wallet: same, added: false };
  const problem = strictAddressProblem(coin, network, input.address);
  if (problem) throw new AddressError(`${netName(coin, network)}: ${problem}`);

  const current = siblings.filter((w) => !w.retiredAt);
  if (!same || same.retiredAt) {
    if (current.length >= ADDRESS_LIMITS.perNetwork) {
      throw new AddressError(`You already have ${current.length} ${coin} addresses on ${netName(coin, network)}. Remove one first.`);
    }
    if ((await tx.wallet.count({ where: { accountId, ...live } })) >= ADDRESS_LIMITS.perAccount) {
      throw new AddressError(`A store can have up to ${ADDRESS_LIMITS.perAccount} addresses. Remove one first.`);
    }
  }
  const data = {
    active: true,
    retiredAt: null,
    // A new address queues behind the others: buyers keep seeing the one they saw.
    priority: input.priority ?? (current.length ? Math.max(...current.map((w) => w.priority)) + 1 : 0),
    preferredNetwork: current.some((w) => w.preferredNetwork),
    ...(input.sortOrder === undefined ? {} : { sortOrder: input.sortOrder }),
    ...(input.label === undefined ? {} : { label: input.label }),
    ...(input.qrImageUrl === undefined ? {} : { qrImageUrl: input.qrImageUrl }),
  };
  const wallet = same
    ? await tx.wallet.update({ where: { id: same.id }, data })
    : await tx.wallet.create({ data: { accountId, coin, network, address, ...data } });
  log({
    action: 'address.added', target: wallet.id, coin, network,
    note: `${coin} on ${netName(coin, network)} added: ${shortAddress(address)}`,
    detail: { coin, network, address },
  });
  return { wallet, added: true };
}

async function retireIn(tx: Tx, log: (c: Change) => void, w: Wallet): Promise<void> {
  await tx.wallet.update({ where: { id: w.id }, data: { active: false, retiredAt: new Date() } });
  log({
    action: 'address.removed', target: w.id, coin: w.coin, network: w.network,
    note: `${w.coin} on ${netName(w.coin, w.network)} removed: ${shortAddress(w.address)}`,
    detail: { coin: w.coin, network: w.network, address: w.address },
  });
}

async function mine(tx: Tx, actor: Actor, id: string): Promise<Wallet> {
  const w = await tx.wallet.findFirst({ where: { id, accountId: actor.accountId, ...live } });
  if (!w) throw new AddressError('That address no longer exists.');
  return w;
}

/** Save one coin on one or more networks. All of them, or none. */
export async function addAddresses(
  actor: Actor,
  coin: string,
  entries: { network: string; address: string }[],
  label = '',
): Promise<{ added: number; standby: number }> {
  return change(actor, async (tx, log) => {
    const [last, existing] = await Promise.all([
      tx.wallet.aggregate({ where: { accountId: actor.accountId, ...live }, _max: { sortOrder: true } }),
      tx.wallet.findFirst({ where: { accountId: actor.accountId, coin, ...live }, select: { sortOrder: true } }),
    ]);
    const sortOrder = existing?.sortOrder ?? (last._max.sortOrder ?? 0) + 10;
    let added = 0;
    let standby = 0;
    for (const e of entries) {
      const r = await addIn(tx, log, actor.accountId, { coin, ...e, sortOrder, ...(label ? { label } : {}) });
      if (!r.added) continue;
      added += 1;
      const ahead = await tx.wallet.count({
        where: { accountId: actor.accountId, coin, network: e.network, active: true, ...live, priority: { lt: r.wallet.priority } },
      });
      if (ahead) standby += 1;
    }
    return { added, standby };
  });
}

/** Change an address, its label or its QR image. The old address is retired, not overwritten. */
export async function editAddress(
  actor: Actor,
  id: string,
  input: { address: string; label: string; qrImageUrl: string | null },
): Promise<void> {
  await change(actor, async (tx, log) => {
    const w = await mine(tx, actor, id);
    if (canonicalAddress(input.address) === canonicalAddress(w.address)) {
      await tx.wallet.update({ where: { id: w.id }, data: { label: input.label, qrImageUrl: input.qrImageUrl } });
      if (input.qrImageUrl !== w.qrImageUrl) {
        // A QR image can point a buyer at another address, so it is announced too.
        log({
          action: 'address.qr', target: w.id, coin: w.coin, network: w.network,
          note: `${w.coin} on ${netName(w.coin, w.network)}: QR image ${input.qrImageUrl ? 'changed' : 'removed'}`,
          detail: { from: w.qrImageUrl, to: input.qrImageUrl },
        });
      } else if (input.label !== w.label) {
        log({
          action: 'address.label', target: w.id, coin: w.coin, network: w.network,
          note: `${shortAddress(w.address)} labelled “${input.label || 'no label'}”`,
        });
      }
      return;
    }
    const duplicate = (await tx.wallet.findMany({ where: { accountId: actor.accountId, coin: w.coin, network: w.network, ...live } })).some(
      (o) => canonicalAddress(o.address) === canonicalAddress(input.address),
    );
    if (duplicate) throw new AddressError('You have already saved that address on this network.');
    await retireIn(tx, log, w);
    // A custom QR image shows the old address, so it goes unless it was replaced too.
    const qrImageUrl = input.qrImageUrl === w.qrImageUrl ? null : input.qrImageUrl;
    const { wallet } = await addIn(tx, log, actor.accountId, {
      coin: w.coin, network: w.network, address: input.address, label: input.label, qrImageUrl, sortOrder: w.sortOrder, priority: w.priority,
    });
    await tx.wallet.update({ where: { id: wallet.id }, data: { active: w.active, preferredNetwork: w.preferredNetwork } });
  });
}

export async function removeAddress(actor: Actor, id: string): Promise<void> {
  await change(actor, async (tx, log) => retireIn(tx, log, await mine(tx, actor, id)));
}

export async function setAddressShown(actor: Actor, id: string, shown: boolean): Promise<void> {
  await change(actor, async (tx, log) => {
    const w = await mine(tx, actor, id);
    if (w.active === shown) return;
    await tx.wallet.update({ where: { id: w.id }, data: { active: shown } });
    log({
      action: shown ? 'address.shown' : 'address.hidden', target: w.id, coin: w.coin, network: w.network,
      note: `${w.coin} on ${netName(w.coin, w.network)} ${shown ? 'shown again' : 'hidden'}: ${shortAddress(w.address)}`,
    });
  });
}

/** Buyers see the first address of each network; the rest stand by. */
export async function makeAddressFirst(actor: Actor, id: string): Promise<void> {
  await change(actor, async (tx, log) => {
    const w = await mine(tx, actor, id);
    const rows = await tx.wallet.findMany({
      where: { accountId: actor.accountId, coin: w.coin, network: w.network, ...live },
      orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
    });
    const ordered = [w, ...rows.filter((r) => r.id !== w.id)];
    for (const [priority, r] of ordered.entries()) {
      await tx.wallet.update({ where: { id: r.id }, data: { priority, ...(r.id === w.id ? { active: true } : {}) } });
    }
    log({
      action: 'address.first', target: w.id, coin: w.coin, network: w.network,
      note: `${w.coin} on ${netName(w.coin, w.network)} now goes to ${shortAddress(w.address)}`,
      detail: { address: w.address },
    });
  });
}

/** Offer this network first when a buyer picks the coin. */
export async function preferNetwork(actor: Actor, coin: string, network: string): Promise<void> {
  await change(actor, async (tx, log) => {
    const found = await tx.wallet.count({ where: { accountId: actor.accountId, coin, network, ...live } });
    if (!found) throw new AddressError('That network no longer exists.');
    await tx.wallet.updateMany({ where: { accountId: actor.accountId, coin }, data: { preferredNetwork: false } });
    await tx.wallet.updateMany({ where: { accountId: actor.accountId, coin, network }, data: { preferredNetwork: true } });
    log({ action: 'address.network', target: `${coin}:${network}`, coin, network, note: `${coin} buyers are offered ${netName(coin, network)} first` });
  });
}

/**
 * Setup wizard: the form lists every address, so for each coin and network it
 * mentions, what it says is what the store should have.
 */
export async function replaceAddresses(actor: Actor, rows: { coin: string; network: string; address: string }[]): Promise<void> {
  await change(actor, async (tx, log) => {
    const groups = new Map<string, { coin: string; network: string; addresses: string[]; sortOrder: number }>();
    rows.forEach((r, i) => {
      const key = `${r.coin}\n${r.network}`;
      const g = groups.get(key) ?? { coin: r.coin, network: r.network, addresses: [], sortOrder: i };
      if (r.address) g.addresses.push(r.address);
      groups.set(key, g);
    });
    for (const g of groups.values()) {
      const wanted = new Set(g.addresses.map(canonicalAddress));
      const have = await tx.wallet.findMany({ where: { accountId: actor.accountId, coin: g.coin, network: g.network, active: true, ...live } });
      for (const w of have) if (!wanted.has(canonicalAddress(w.address))) await retireIn(tx, log, w);
      for (const address of g.addresses) await addIn(tx, log, actor.accountId, { coin: g.coin, network: g.network, address, sortOrder: g.sortOrder });
    }
  });
}
