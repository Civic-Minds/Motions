/**
 * One-off: build a meeting-reference → date map for the 2018-2022 Toronto
 * council term from TMMIS. The City's 2018-2022 voting-record CSV leaves
 * Date/Time blank on most rows, so import_open_data.js falls back to the
 * meeting date from this file.
 *
 *   node scripts/build_toronto_2018_meeting_dates.js
 *
 * Writes scripts/data/toronto_2018_2022_meeting_dates.json ({ "2019.CC1": "2018-12-04" }).
 */
import fs from 'fs';
import path from 'path';
import fetch from 'node-fetch';

const TMMIS_BASE = 'https://secure.toronto.ca/council/api';
const TERM_ID_2018_2022 = 7;
const OUT_PATH = path.join(process.cwd(), 'scripts/data/toronto_2018_2022_meeting_dates.json');

// Same headers fetch_meetings.js uses for TMMIS.
const BROWSER_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Accept': 'application/json, text/plain, */*',
    'Accept-Language': 'en-CA,en;q=0.9',
    'Referer': 'https://secure.toronto.ca/council/',
    'Origin': 'https://secure.toronto.ca',
    'sec-ch-ua': '"Chromium";v="124", "Google Chrome";v="124", "Not-A.Brand";v="99"',
    'sec-ch-ua-mobile': '?0',
    'sec-ch-ua-platform': '"macOS"',
    'sec-fetch-dest': 'empty',
    'sec-fetch-mode': 'cors',
    'sec-fetch-site': 'same-origin',
};

async function tmmisGet(urlPath) {
    const res = await fetch(`${TMMIS_BASE}${urlPath}`, { headers: BROWSER_HEADERS });
    if (!res.ok) throw new Error(`TMMIS ${urlPath} returned HTTP ${res.status}`);
    return res.json();
}

const torontoDate = ms => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });

const bodies = (await tmmisGet(`/multiple/decisionbody-list.json?termId=${TERM_ID_2018_2022}`)).Records ?? [];
const dates = {};
for (const body of bodies) {
    const meetings = (await tmmisGet(`/multiple/meeting.json?decisionBodyId=${body.decisionBodyId}`)).Records ?? [];
    for (const meeting of meetings) {
        if (meeting.meetingReference && meeting.meetingDate) dates[meeting.meetingReference] = torontoDate(meeting.meetingDate);
    }
    await new Promise(resolve => setTimeout(resolve, 300));
}

const sorted = Object.fromEntries(Object.entries(dates).sort(([a], [b]) => a.localeCompare(b)));
fs.writeFileSync(OUT_PATH, `${JSON.stringify(sorted, null, 2)}\n`);
console.log(`Wrote ${Object.keys(sorted).length} meeting dates from ${bodies.length} decision bodies to ${OUT_PATH}`);
