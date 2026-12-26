// The public Vercel Blob store that holds every city's data files. The one place its address is typed.
export const BLOB_BASE = 'https://qcbqayy3ivvb6sia.public.blob.vercel-storage.com';

/** One data file's Response, by its key ("motions.json", "vancouver/meetings.json", "cache/elo_scores.json"). */
export function readDataFile(key) {
  return fetch(`${BLOB_BASE}/${key}`);
}
