import { dataFileKey, pageFileKey } from '../api/_lib/dataFile.js';
import { storeReader } from './store.js';

/**
 * /api/data on the Worker. Vercel's version gzips the file in memory; here the stored file is passed straight through as a
 * stream and Cloudflare compresses the answer for the browsers that accept it.
 */
export async function dataResponse(pathWithQuery, env) {
  const key = dataFileKey(new URL(pathWithQuery, 'https://motions.watch'));
  return key ? storedFile(key, env) : Response.json({ error: 'Invalid data request' }, { status: 400 });
}

/** /data/<file>: the ward map, candidates, tenure and expenses, or null for any other file. */
export async function pageFileResponse(pathname, env) {
  const key = pageFileKey(pathname);
  return key ? storedFile(key, env) : null;
}

async function storedFile(key, env) {
  const stored = await storeReader(env)(key);
  if (!stored.ok) return new Response('Data unavailable', { status: stored.status, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  return new Response(stored.body, {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400',
      Vary: 'Accept-Encoding',
    },
  });
}
