import { JURISDICTIONS } from '../../src/constants/jurisdictions.js';
import { BLOB_BASE } from './blob.js';

const ALLOWED_FILES = new Set(['motions.json', 'meetings.json', 'councillors.json', 'metadata.json']);

// Which Blob file /api/data asks for, or null for a request it refuses.
export function dataFileUrl(url) {
  const file = url.searchParams.get('file');
  const jurisdiction = url.searchParams.get('jurisdiction') || 'toronto';
  if (!ALLOWED_FILES.has(file) || !JURISDICTIONS[jurisdiction]) return null;
  const prefix = jurisdiction === 'toronto' ? '' : `${jurisdiction}/`;
  return `${BLOB_BASE}/${prefix}${file}`;
}
