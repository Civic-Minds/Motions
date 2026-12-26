/**
 * upload_to_blob.js
 *
 * Uploads the refreshed data and cache files to both stores: Vercel's Blob and Cloudflare's R2 (CIV-6017).
 * Run after import_open_data.js and fetch_meetings.js.
 * Requires BLOB_READ_WRITE_TOKEN, and the R2 settings in lib/dataStores.js. If a store refuses a file, the rest are still
 * written and the run then fails, naming each file and store.
 */

import fs from 'fs';
import path from 'path';
import { putBoth } from './lib/dataStores.js';


// Local runs can use the repo's ignored .env; CI continues to provide secrets
// through the workflow environment.
try { process.loadEnvFile?.('.env'); } catch { console.warn('Could not load .env; using the existing environment.'); }

const DATA_FILES = ['motions.json', 'meetings.json', 'councillors.json', 'candidates.json', 'tenure.json', 'expenses.json', 'wards.geojson', 'metadata.json'];
const CACHE_FILES = ['summaries_cache.json', 'elo_scores.json', 'notability_cache.json', 'vancouver_address_geocodes.json'];

const failed = [];

async function upload(key, filePath) {
  const failures = await putBoth(key, fs.readFileSync(filePath));
  failed.push(...failures);
  if (!failures.length) console.log(`✅ Uploaded ${key} to both stores`);
}

async function uploadDataDirectory(directory, prefix = '') {
  for (const filename of DATA_FILES) {
    const filePath = path.join(process.cwd(), directory, filename);
    if (!fs.existsSync(filePath)) { console.log(`⏭️  Skipped ${prefix}${filename} (not found)`); continue; }
    await upload(`${prefix}${filename}`, filePath);
  }
}

// --vancouver / --vancouver-only kept for the existing CI workflow; --city=<id>
// and --city-only=<id> generalize the same "also upload this city" / "only this
// city" pattern for cities added after Vancouver.
const cityOnlyArg = process.argv.find(arg => arg.startsWith('--city-only='));
const cityArg = process.argv.find(arg => arg.startsWith('--city='));
const vancouverOnly = process.argv.includes('--vancouver-only');
const secondaryCity = cityOnlyArg ? cityOnlyArg.slice('--city-only='.length)
  : cityArg ? cityArg.slice('--city='.length)
  : (process.argv.includes('--vancouver') || vancouverOnly) ? 'vancouver'
  : null;

if (!vancouverOnly && !cityOnlyArg) await uploadDataDirectory('public/data');
if (secondaryCity) await uploadDataDirectory(`public/data/${secondaryCity}`, `${secondaryCity}/`);

// A city-only upload sends only that city's caches (CACHE_CITY). Toronto's
// caches (summaries, notability) go up only with Toronto's data, so a local
// city-only run can't overwrite them with a partial local copy.
const uploadsToronto = !vancouverOnly && !cityOnlyArg;
const CACHE_CITY = { 'vancouver_address_geocodes.json': 'vancouver' };
const cacheBelongsToUpload = filename =>
  CACHE_CITY[filename] ? CACHE_CITY[filename] === secondaryCity : uploadsToronto;

for (const filename of CACHE_FILES) {
  const filePath = path.join(process.cwd(), 'scripts/cache', filename);
  if (!fs.existsSync(filePath) || !cacheBelongsToUpload(filename)) continue;
  await upload(`cache/${filename}`, filePath);
}

if (failed.length) {
  for (const failure of failed) console.error(`❌ Could not upload ${failure}`);
  process.exit(1);
}
