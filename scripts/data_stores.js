/**
 * Copies Vercel's data files to Cloudflare's bucket, or checks that every file is identical in both (CIV-6017).
 * node scripts/data_stores.js copy | compare
 * Needs BLOB_READ_WRITE_TOKEN (to list Vercel's files) and the R2 settings in scripts/lib/dataStores.js.
 */
import { contentTypeOf, getBlob, getR2, listBlob, putR2 } from './lib/dataStores.js';

const mode = process.argv[2];
if (mode !== 'copy' && mode !== 'compare') throw new Error('Say copy or compare');

const files = await listBlob();
if (!files.length) throw new Error("Vercel's store lists no files");

let different = 0;
for (const key of files) {
  const live = await getBlob(key);
  if (mode === 'copy') await putR2(key, live, contentTypeOf(key)).catch(error => { throw new Error(`Could not copy ${key}: ${error.message}`, { cause: error }); });
  const copy = await getR2(key);
  const same = copy !== null && live.equals(copy);
  if (!same) different++;
  console.log(`${same ? 'same' : copy ? 'DIFFERENT' : 'MISSING'} ${key} (${live.length} bytes)`);
}
console.log(`${files.length} files, ${different} not identical`);
if (different) process.exit(1);
