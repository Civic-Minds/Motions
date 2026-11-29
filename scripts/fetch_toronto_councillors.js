/**
 * fetch_toronto_councillors.js
 *
 * Rebuilds public/data/councillors.json (Toronto's sitting council: mayor plus
 * 25 ward councillors) from the City's "Elected Officials Contact Information"
 * Open Data set, always using the newest term the City has published. Run on
 * every refresh so the roster follows elections without hand edits.
 *
 * Fails safe: if the City's data can't be fetched or doesn't look like a full
 * council, the existing councillors.json is left untouched.
 *
 * Usage: node scripts/fetch_toronto_councillors.js
 */

import fs from 'node:fs';
import path from 'node:path';

const CKAN = 'https://ckan0.cf.opendata.inter.prod-toronto.ca/api/3/action';
const PACKAGE_ID = 'elected-officials-contact-information';
const OUT_PATH = path.join(process.cwd(), 'public/data/councillors.json');
const WARD_COUNT = 25;

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
  const body = await res.json();
  if (!body.success) throw new Error(`CKAN request failed for ${url}`);
  return body.result;
}

// Newest term's datastore resource, e.g. "2026-2030 Elected Officials Contact Info".
async function latestTermResource() {
  const pkg = await getJson(`${CKAN}/package_show?id=${PACKAGE_ID}`);
  const terms = pkg.resources
    .filter(r => r.datastore_active)
    .map(r => ({ id: r.id, name: r.name, start: Number(/^(\d{4})-\d{4}\b/.exec(r.name)?.[1]) }))
    .filter(r => r.start)
    .sort((a, b) => b.start - a.start);
  if (!terms.length) throw new Error('No term resources found');
  return terms[0];
}

const clean = v => (v == null || v === 'None' || String(v).trim() === '' ? null : String(v).trim());

function toCouncillor(row) {
  const role = clean(row['Primary role']);
  const isMayor = role?.toLowerCase() === 'mayor';
  const address = [row['Address line 1'], row['Address line 2']].map(clean).filter(Boolean).join(', ');
  const suite = /Suite\s+([A-Z]?\d+[A-Z]?)/i.exec(address)?.[1] ?? null;
  const record = {
    ward: isMayor ? '0' : clean(row['District ID']),
    name: `${clean(row['First name'])} ${clean(row['Last name'])}`,
    email: clean(row['Email'])?.toLowerCase() ?? null,
    phone: clean(row['Phone']),
    suite,
  };
  if (isMayor) record.role = 'Mayor';
  return record;
}

async function main() {
  const term = await latestTermResource();
  const data = await getJson(`${CKAN}/datastore_search?resource_id=${term.id}&limit=100`);
  const councillors = data.records.map(toCouncillor);

  const wards = councillors.filter(c => c.ward !== '0').map(c => Number(c.ward));
  const mayors = councillors.filter(c => c.role === 'Mayor');
  const fullCouncil = mayors.length === 1
    && wards.length === WARD_COUNT
    && new Set(wards).size === WARD_COUNT
    && wards.every(w => w >= 1 && w <= WARD_COUNT)
    && councillors.every(c => c.name && !c.name.includes('null'));
  if (!fullCouncil) {
    throw new Error(`"${term.name}" doesn't look like a full council (${mayors.length} mayor, ${wards.length} wards)`);
  }

  councillors.sort((a, b) => (a.ward === '0') - (b.ward === '0') || Number(a.ward) - Number(b.ward));
  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, JSON.stringify(councillors, null, 2));
  console.log(`Wrote ${councillors.length} Toronto council members from "${term.name}".`);
}

main().catch(err => {
  console.warn(`⚠️  Toronto councillors not refreshed, keeping existing file: ${err.message}`);
});
