import { readDataFile } from './_lib/blob.js';
const SITE_URL = 'https://motions.watch';
// Mirrors the `public` flag in src/constants/jurisdictions.js — this is a
// plain Node function, not Vite, so it can't import that module's DEV check.
const PUBLIC_CITY_IDS = new Set(['toronto', 'vancouver', 'yellowknife']);

function escapeXml(value) {
  return String(value).replace(/[<>&'"]/g, char => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[char]));
}

async function loadJson(path, read) {
  const response = await read(path);
  return response.ok ? response.json() : [];
}

export default async function handler(request, response) {
  const read = request.readDataFile ?? readDataFile; // the Worker brings its own store
  const [torontoMotions, torontoCouncillors, torontoMeetings, vancouverMotions, vancouverCouncillors, vancouverMeetings, yellowknifeMotions, yellowknifeCouncillors, yellowknifeMeetings] = await Promise.all([
    loadJson('motions.json', read),
    loadJson('councillors.json', read),
    loadJson('meetings.json', read),
    loadJson('vancouver/motions.json', read),
    loadJson('vancouver/councillors.json', read),
    loadJson('vancouver/meetings.json', read),
    loadJson('yellowknife/motions.json', read),
    loadJson('yellowknife/councillors.json', read),
    loadJson('yellowknife/meetings.json', read),
  ]);
  const paths = new Set(['/']);
  const addCityPaths = (city, motions, councillors, meetings, hasWards = false) => {
    for (const suffix of ['/cities', '/sources', '/privacy', '/terms', '/councillors', '/committees', '/meetings', '/map', '/learn', '/transparency']) {
      paths.add(`/${city}${suffix}`);
    }
    paths.add(`/${city}`);
    if (city === 'toronto') {
      paths.add('/toronto/council-voting-records');
      paths.add('/toronto/ward-voting-records');
      paths.add('/toronto/councillor-voting-records');
    }
    if (hasWards) {
      paths.add(`/${city}/speak`);
      paths.add(`/${city}/wards`);
      for (let ward = 1; ward <= 25; ward++) paths.add(`/${city}/wards/${ward}`);
    }
    for (const motion of motions) if (motion.id && !motion.parentId) paths.add(`/${city}/motions/${motion.id}`);
    for (const councillor of councillors) {
      const name = typeof councillor === 'string' ? councillor : councillor.name;
      if (name) paths.add(`/${city}/councillors/${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`);
    }
    for (const meeting of meetings) if (meeting.meetingReference) paths.add(`/${city}/meetings/${meeting.meetingReference}`);
  };
  addCityPaths('toronto', torontoMotions, torontoCouncillors, torontoMeetings, true);
  addCityPaths('vancouver', vancouverMotions, vancouverCouncillors, vancouverMeetings);
  if (PUBLIC_CITY_IDS.has('yellowknife')) addCityPaths('yellowknife', yellowknifeMotions, yellowknifeCouncillors, yellowknifeMeetings);

  const body = [...paths].map(path => `<url><loc>${escapeXml(`${SITE_URL}${path}`)}</loc></url>`).join('');
  response.setHeader('Content-Type', 'application/xml; charset=utf-8');
  response.setHeader('Cache-Control', 'public, max-age=300, s-maxage=3600');
  response.status(200).send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${body}</urlset>`);
}
