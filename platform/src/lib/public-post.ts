import 'server-only';
import dns from 'node:dns';
import https from 'node:https';
import net from 'node:net';

/**
 * Sending to an address a merchant typed in.
 *
 * The name is looked up here and every answer checked, and the connection goes
 * to exactly those answers. Checking the name when it is saved is not enough:
 * it can be pointed at our own network afterwards.
 */

const v4 = new net.BlockList();
for (const [address, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3],
] as const) v4.addSubnet(address, bits);
/** Only global unicast is public, less the ranges that carry an IPv4 address inside. */
const v6Public = new net.BlockList();
v6Public.addSubnet('2000::', 3, 'ipv6');
const v6Wrapped = new net.BlockList();
v6Wrapped.addSubnet('2002::', 16, 'ipv6');
v6Wrapped.addSubnet('2001::', 32, 'ipv6');

export function isPublicIp(ip: string): boolean {
  if (net.isIPv4(ip)) return !v4.check(ip);
  return net.isIPv6(ip) && v6Public.check(ip, 'ipv6') && !v6Wrapped.check(ip, 'ipv6');
}

/** The names and literal addresses that can be refused before any lookup. */
export function isPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/\.$/, '').replace(/^\[|\]$/g, '');
  if (net.isIP(h)) return !isPublicIp(h);
  return !h.includes('.') || /\.(localhost|local|internal|lan|home|arpa)$/.test(h);
}

const PRIVATE = 'That address is not reachable from the internet.';

const lookup: net.LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, '', 0);
    const list = addresses as dns.LookupAddress[];
    if (!list.length || list.some((a) => !isPublicIp(a.address))) return callback(new Error(PRIVATE), '', 0);
    if (options.all) return (callback as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, list);
    callback(null, list[0].address, list[0].family);
  });
};

/** POST and read the start of the answer. Follows no redirect. */
export function postPublic(
  raw: string,
  body: string,
  headers: Record<string, string>,
  { timeoutMs = 10_000, keep = 2_000 } = {},
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const url = new URL(raw);
    if (url.protocol !== 'https:') return reject(new Error('Only https addresses are sent to.'));
    if (isPrivateHost(url.hostname)) return reject(new Error(PRIVATE));
    const signal = AbortSignal.timeout(timeoutMs);
    const fail = (error: Error) => reject(signal.aborted ? new Error(`Timed out after ${timeoutMs / 1000} seconds.`) : error);
    const req = https.request(
      url,
      { method: 'POST', headers: { ...headers, 'Content-Length': String(Buffer.byteLength(body)) }, lookup, signal, agent: false },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        const done = () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8').replace(/\0/g, '').slice(0, keep) });
        res.on('data', (chunk: Buffer) => {
          chunks.push(chunk);
          size += chunk.length;
          if (size >= keep) {
            done();
            res.destroy();
          }
        });
        res.on('end', done);
        res.on('error', fail);
      },
    );
    req.on('error', fail);
    req.end(body);
  });
}
