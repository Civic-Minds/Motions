import { dataFileUrl } from '../api/_lib/dataFile.js';

/**
 * /api/data on the Worker. Vercel's version gzips the file in memory; here the Blob file is passed straight through as a
 * stream and Cloudflare compresses the answer for the browsers that accept it.
 */
export async function dataResponse(pathWithQuery) {
  const source = dataFileUrl(new URL(pathWithQuery, 'https://motions.watch'));
  if (!source) return Response.json({ error: 'Invalid data request' }, { status: 400 });
  const upstream = await fetch(source);
  if (!upstream.ok) return new Response('Data unavailable', { status: upstream.status, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  return new Response(upstream.body, {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400',
      Vary: 'Accept-Encoding',
    },
  });
}
