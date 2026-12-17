import 'server-only';
import { createHash, createHmac } from 'node:crypto';

/**
 * Private file storage on Cloudflare R2, spoken to over its S3 API with a
 * hand-signed request (AWS Signature V4). No SDK: three calls do not need one.
 *
 * Nothing here is public. Objects are read back only through our own routes,
 * after the caller's access to the confirmation has been checked.
 *
 * Settings (all four required to turn uploads on):
 *   R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET
 * Optional: R2_ENDPOINT (EU jurisdiction buckets, or a local S3 for tests),
 *           R2_REGION (default "auto").
 */

type Config = { endpoint: string; bucket: string; accessKey: string; secret: string; region: string };

function config(): Config | null {
  const accessKey = process.env.R2_ACCESS_KEY_ID?.trim();
  const secret = process.env.R2_SECRET_ACCESS_KEY?.trim();
  const bucket = process.env.R2_BUCKET?.trim();
  const account = process.env.R2_ACCOUNT_ID?.trim();
  const endpoint = (process.env.R2_ENDPOINT?.trim() || (account ? `https://${account}.r2.cloudflarestorage.com` : '')).replace(/\/+$/, '');
  if (!accessKey || !secret || !bucket || !endpoint) return null;
  return { endpoint, bucket, accessKey, secret, region: process.env.R2_REGION?.trim() || 'auto' };
}

/** Whether receipt uploads can be offered at all. */
export function storageConfigured(): boolean {
  return config() !== null;
}

const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
const hmac = (key: string | Buffer, data: string) => createHmac('sha256', key).update(data, 'utf8').digest();

/** Our keys are generated, never user-supplied: letters, digits and / . _ - only. */
function assertKey(key: string) {
  if (!/^[A-Za-z0-9/_.-]{1,300}$/.test(key) || key.includes('..')) throw new Error('Invalid storage key.');
}

async function send(method: 'PUT' | 'GET' | 'DELETE', key: string, body?: Buffer, contentType?: string): Promise<Response> {
  const c = config();
  if (!c) throw new Error('File storage is not configured.');
  assertKey(key);
  const url = new URL(`${c.endpoint}/${c.bucket}/${key}`);
  const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
  const day = amzDate.slice(0, 8);
  const payloadHash = sha256(body ?? '');

  const headers: Record<string, string> = {
    host: url.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (body && contentType) headers['content-type'] = contentType;
  const names = Object.keys(headers).sort();
  const canonical = [method, url.pathname, '', names.map((n) => `${n}:${headers[n]}\n`).join(''), names.join(';'), payloadHash].join('\n');
  const scope = `${day}/${c.region}/s3/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonical)].join('\n');
  const signingKey = hmac(hmac(hmac(hmac(`AWS4${c.secret}`, day), c.region), 's3'), 'aws4_request');
  const signature = createHmac('sha256', signingKey).update(toSign, 'utf8').digest('hex');

  const { host: _host, ...sent } = headers; // fetch sets Host itself, to the same value.
  return fetch(url, {
    method,
    headers: { ...sent, authorization: `AWS4-HMAC-SHA256 Credential=${c.accessKey}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}` },
    body: body ? new Uint8Array(body) : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
  });
}

export async function putObject(key: string, body: Buffer, contentType: string): Promise<void> {
  const res = await send('PUT', key, body, contentType);
  if (!res.ok) throw new Error(`Storage refused the upload (${res.status}).`);
}

/** The object's bytes as a stream, or null when it is gone. */
export async function getObject(key: string): Promise<ReadableStream<Uint8Array> | null> {
  const res = await send('GET', key);
  if (res.status === 404) return null;
  if (!res.ok || !res.body) throw new Error(`Storage refused the download (${res.status}).`);
  return res.body;
}

export async function deleteObject(key: string): Promise<void> {
  const res = await send('DELETE', key);
  if (!res.ok && res.status !== 404) throw new Error(`Storage refused the delete (${res.status}).`);
}
