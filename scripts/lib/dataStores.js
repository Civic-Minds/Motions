// Where the council data is kept: Vercel's Blob store, and Cloudflare's R2 bucket for Motions (CIV-6017). Every refresh writes
// both while the site moves to Cloudflare.
import { list, put } from '@vercel/blob';
import { AwsClient } from 'aws4fetch';
import { readDataFile } from '../../api/_lib/blob.js';

const R2_BUCKET = 'motions-data';

let r2;
function r2Client() {
  if (r2) return r2;
  const { R2_ACCESS_KEY_ID: accessKeyId, R2_SECRET_ACCESS_KEY: secretAccessKey, CLOUDFLARE_ACCOUNT_ID: account } = process.env;
  if (!accessKeyId || !secretAccessKey || !account) throw new Error('R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and CLOUDFLARE_ACCOUNT_ID must be set');
  r2 = { client: new AwsClient({ accessKeyId, secretAccessKey, service: 's3', region: 'auto', retries: 3 }), base: `https://${account}.r2.cloudflarestorage.com/${R2_BUCKET}` };
  return r2;
}

export async function putR2(key, content, contentType) {
  const { client, base } = r2Client();
  const response = await client.fetch(`${base}/${key}`, { method: 'PUT', body: content, headers: { 'Content-Type': contentType } });
  if (!response.ok) throw new Error(`Cloudflare refused it, HTTP ${response.status} ${(await response.text()).slice(0, 200)}`);
}

/** The file's bytes in R2, or null when it isn't there. */
export async function getR2(key) {
  const { client, base } = r2Client();
  const response = await client.fetch(`${base}/${key}`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Cloudflare ${key}: HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

/** The file's bytes in Vercel's store. */
export async function getBlob(key) {
  const response = await readDataFile(key);
  if (!response.ok) throw new Error(`Vercel ${key}: HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

export async function listBlob() {
  const files = [];
  let cursor;
  do {
    const page = await list({ cursor });
    files.push(...page.blobs.map(blob => blob.pathname));
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return files.sort();
}

export const contentTypeOf = key => (key.endsWith('.geojson') ? 'application/geo+json' : 'application/json');

/** Writes one file to both stores, Vercel's first because the live site reads it. Returns which stores failed, with why. */
export async function putBoth(key, content, stores = { Vercel: putBlob, Cloudflare: putR2 }) {
  const failed = [];
  for (const [store, write] of Object.entries(stores)) {
    try {
      await write(key, content, contentTypeOf(key));
    } catch (error) {
      failed.push(`${key} to ${store}: ${error.message}`);
    }
  }
  return failed;
}

function putBlob(key, content, contentType) {
  return put(key, content, { access: 'public', addRandomSuffix: false, allowOverwrite: true, contentType });
}
