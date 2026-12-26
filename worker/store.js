import { readDataFile } from '../api/_lib/blob.js';

/**
 * How the Worker reads a data file by its key: from Motions' own bucket when it is bound (DATA in wrangler.jsonc), else from
 * Vercel's store. Taking the binding out is the way back.
 */
export function storeReader(env) {
  if (!env.DATA) return readDataFile;
  return async key => {
    const stored = await env.DATA.get(key);
    return stored ? new Response(stored.body) : new Response(null, { status: 404 });
  };
}
