/**
 * Downloads earlier data files from the store before a refresh, by key: node scripts/download_data.js motions.json cache/elo_scores.json
 * Data goes to public/data/, caches to scripts/cache/. A file that can't be downloaded stops the refresh: starting without
 * it would drop saved summaries and locations, then upload the loss.
 * Reads Vercel's store, or Cloudflare's when DATA_SOURCE is "cloudflare" (CIV-6017; the repository variable of that name).
 */
import fs from 'node:fs';
import path from 'node:path';
import { getBlob, getR2 } from './lib/dataStores.js';

const read = process.env.DATA_SOURCE === 'cloudflare' ? getR2 : getBlob;
const keys = process.argv.slice(2);
if (!keys.length) throw new Error('Name at least one file to download');

for (const key of keys) {
  const target = key.startsWith('cache/') ? path.join('scripts', key) : path.join('public/data', key);
  let text;
  for (let attempt = 1; text === undefined; attempt++) {
    try {
      const file = await read(key);
      if (!file) throw new Error('the file is not there');
      text = file.toString('utf8');
      JSON.parse(text);
    } catch (error) {
      text = undefined;
      if (attempt === 3) throw new Error(`Could not download ${key}: ${error.message}`, { cause: error });
      await new Promise(resolve => setTimeout(resolve, 5000 * attempt));
    }
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, text);
  console.log(`Downloaded ${key} (${text.length.toLocaleString('en-CA')} characters)`);
}
