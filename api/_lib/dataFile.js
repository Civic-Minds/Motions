import { JURISDICTIONS } from '../../src/constants/jurisdictions.js';

const ALLOWED_FILES = new Set(['motions.json', 'meetings.json', 'councillors.json', 'metadata.json']);

// The key of the file /api/data asks for, or null for a request it refuses.
export function dataFileKey(url) {
  const file = url.searchParams.get('file');
  const jurisdiction = url.searchParams.get('jurisdiction') || 'toronto';
  if (!ALLOWED_FILES.has(file) || !JURISDICTIONS[jurisdiction]) return null;
  const prefix = jurisdiction === 'toronto' ? '' : `${jurisdiction}/`;
  return `${prefix}${file}`;
}

// Toronto's files the pages read straight from the store. On Vercel the browser asks the store itself (VITE_BLOB_BASE_URL);
// on Cloudflare the build leaves that unset, so the pages ask for /data/<file> and the Worker answers.
const PAGE_FILES = new Set(['candidates.json', 'tenure.json', 'expenses.json', 'wards.geojson']);

// The key of the file a /data/<file> address asks for, or null.
export function pageFileKey(pathname) {
  const file = pathname.startsWith('/data/') ? pathname.slice('/data/'.length) : '';
  return PAGE_FILES.has(file) ? file : null;
}
