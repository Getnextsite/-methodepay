import net from 'node:net';
import { domainToASCII } from 'node:url';

/** What a store may use as its checkout address. Pure. */

/** Names that are ours, or shared by everybody on a host. Nobody can claim one. */
const RESERVED = ['methodepay.com', 'methodepay.io', 'vercel.app', 'vercel-dns.com', 'workers.dev', 'onrender.com', 'netlify.app', 'myshopify.com', 'wordpress.com'];
const LOCAL = /\.(localhost|local|internal|lan|home|arpa|test|example|invalid|onion)$/;

const under = (host: string, parent: string) => host === parent || host.endsWith(`.${parent}`);

export function parseHostname(raw: string, ours: string[] = []): { host: string; error?: undefined } | { host?: undefined; error: string } {
  const typed = raw.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/?#].*$/, '').replace(/\.$/, '');
  if (!typed) return { error: 'Enter the address you want, such as pay.yourstore.com.' };
  const host = domainToASCII(typed);
  const labels = host.split('.');
  if (!host || host.length > 253 || net.isIP(host) || !labels.every((l) => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(l)) || !/[a-z]/.test(labels.at(-1)!)) {
    return { error: 'That is not a web address. It should look like pay.yourstore.com.' };
  }
  if ([...RESERVED, ...ours].some((r) => under(host, r)) || LOCAL.test(`.${host}`)) return { error: 'That address cannot be used. Use one on a domain you own.' };
  if (labels.length < 3 || labels[0] === 'www') {
    return { error: 'Put something in front of your domain, such as pay.yourstore.com. Your main address has to keep showing your website.' };
  }
  return { host };
}

/** The Host header without its port. */
export const bareHost = (value: string | null | undefined) => (value ?? '').trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');

/** First words of an address that already mean something in this app. */
const TAKEN = new Set(['api', 'c', 'dashboard', 'downloads', 'forgot', 'invite', 'l', 'login', 'lookup', 'my', 'o', 'onboarding', 'pay', 'platform', 'rails', 'renew', 'reset', 'signup', 'suspended', 't', 'try', '_next']);

/** A product's address: short on the store's own domain, the full one on ours. */
export function productPath(ownDomain: boolean, storeSlug: string, productSlug: string): string {
  return ownDomain && !TAKEN.has(productSlug) ? `/${productSlug}` : `/c/${storeSlug}/${productSlug}`;
}
