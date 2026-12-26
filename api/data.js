import { promisify } from 'node:util';
import { gzip as gzipCallback } from 'node:zlib';
import { readDataFile } from './_lib/blob.js';
import { dataFileKey } from './_lib/dataFile.js';

const gzip = promisify(gzipCallback);

export default async function handler(request, response) {
  const url = new URL(request.url, 'https://motions.watch');
  const key = dataFileKey(url);
  if (!key) {
    response.status(400).json({ error: 'Invalid data request' });
    return;
  }

  const upstream = await readDataFile(key);
  if (!upstream.ok) {
    response.status(upstream.status).send('Data unavailable');
    return;
  }

  const compressed = await gzip(Buffer.from(await upstream.arrayBuffer()));
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Content-Encoding', 'gzip');
  response.setHeader('Cache-Control', 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400');
  response.setHeader('Vary', 'Accept-Encoding');
  response.status(200).send(compressed);
}
