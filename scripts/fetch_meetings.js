/**
 * fetch_meetings.js
 *
 * Downloads the Toronto Open Data meeting schedule CSV and writes
 * public/data/meetings.json with upcoming meetings for the next 90 days.
 *
 * For each upcoming meeting, also fetches the published agenda from the
 * TMMIS API (secure.toronto.ca/council/api/) and stores agenda items.
 *
 * Usage:
 *   node scripts/fetch_meetings.js [--term=2022-2026,2026-2030]
 *
 * The Open Data schedule CSV lags behind a new council term, so upcoming
 * meetings TMMIS already lists are added straight from TMMIS.
 */

import fetch from 'node-fetch';
import fs from 'fs';
import path from 'path';


const DATA_PATH = path.join(process.cwd(), 'public/data/meetings.json');
const CSV_URL = 'https://ckan0.cf.opendata.inter.prod-toronto.ca/datastore/dump/08c8aedb-afba-41f5-830e-bbfb305ebbc7';
const TMMIS_BASE = 'https://secure.toronto.ca/council/api';
const LOOKAHEAD_DAYS = 180;
const LOOKBACK_DAYS  = 365;

// Headers needed to pass Akamai WAF (plain node-fetch won't work without these)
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

// TMMIS's numeric term ID isn't derivable from the term label — each new
// term's ID has to be looked up once (e.g. via the decisionbody-list API
// with a guessed id, or TMMIS's own council-term picker) and added here.
const TERM_IDS = {
    '2022-2026': 8,
    '2026-2030': 9,
};
const TERMS = (process.argv.find(a => a.startsWith('--term='))?.split('=')[1] || '2022-2026,2026-2030').split(',');
const unknownTerm = TERMS.find(term => !TERM_IDS[term]);
if (unknownTerm) {
    console.error(`Unknown term "${unknownTerm}". Known: ${Object.keys(TERM_IDS).join(', ')}. Add its TMMIS term ID to TERM_IDS in fetch_meetings.js.`);
    process.exit(1);
}

// Fetches all decision bodies for a term and returns a name→id map.
async function fetchDecisionBodyIds(termId) {
    const res = await fetch(
        `${TMMIS_BASE}/multiple/decisionbody-list.json?termId=${termId}`,
        { headers: BROWSER_HEADERS }
    );
    if (!res.ok) throw new Error(`decision-body-list HTTP ${res.status}`);
    const data = await res.json();
    const map = {};
    (data?.Records ?? []).forEach(r => {
        if (r.decisionBodyName && r.decisionBodyId) {
            map[r.decisionBodyName.trim()] = r.decisionBodyId;
        }
    });
    console.log(`   Loaded ${Object.keys(map).length} TMMIS decision bodies`);
    return map;
}

// ─── CSV helpers ──────────────────────────────────────────────────────────────

function parseCSVLine(line) {
    const fields = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
            if (inQuotes && line[i + 1] === '"') { current += '"'; i++; }
            else inQuotes = !inQuotes;
        } else if (ch === ',' && !inQuotes) {
            fields.push(current.trim());
            current = '';
        } else {
            current += ch;
        }
    }
    fields.push(current.trim());
    return fields;
}

function parseCSV(text) {
    const lines = text.split('\n');
    const headers = parseCSVLine(lines[0]);
    const rows = [];
    for (let i = 1; i < lines.length; i++) {
        if (!lines[i].trim()) continue;
        const values = parseCSVLine(lines[i]);
        if (values.length >= headers.length) {
            const obj = {};
            headers.forEach((h, j) => obj[h.trim()] = (values[j] || '').trim());
            rows.push(obj);
        }
    }
    return rows;
}

function formatDisplayDate(isoDate) {
    const d = new Date(isoDate + 'T12:00:00');
    return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

function cleanLocation(raw) {
    return raw.replace(/\/Video Conference/i, '').replace(/,\s*$/, '').trim();
}

// ─── TMMIS agenda helpers ──────────────────────────────────────────────────────

async function tmmisGet(path) {
    const res = await fetch(`${TMMIS_BASE}${path}`, { headers: BROWSER_HEADERS });
    if (!res.ok) return null;
    return res.json();
}

// TMMIS meeting lists per decision body, fetched once per run.
const bodyMeetingsCache = new Map();
async function getBodyMeetings(decisionBodyId) {
    if (!bodyMeetingsCache.has(decisionBodyId)) {
        const data = await tmmisGet(`/multiple/meeting.json?decisionBodyId=${decisionBodyId}`);
        bodyMeetingsCache.set(decisionBodyId, data?.Records ?? []);
    }
    return bodyMeetingsCache.get(decisionBodyId);
}

// Returns { meetingId, meetingReference } for a given committee + meetingNumber, or null
async function getMeetingMeta(decisionBodyId, meetingNumber) {
    const match = (await getBodyMeetings(decisionBodyId)).find(r => r.meetingNumber === meetingNumber);
    if (!match) return null;
    return { meetingId: match.meetingId, meetingReference: match.meetingReference };
}

function torontoDate(ms) {
    return new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });
}

function torontoTime(ms) {
    return new Date(ms).toLocaleTimeString('en-US', { timeZone: 'America/Toronto', hour: '2-digit', minute: '2-digit' });
}

// Returns { items, email, startTime, endTime, location } for a meetingId.
async function getMeetingDetail(meetingId) {
    const data = await tmmisGet(`/individual/meeting/${meetingId}.json`);
    const record = data?.Record;
    const items = record?.sections?.flatMap(s => s.agendaItems ?? []) ?? [];
    const when = record?.meeting?.earliestMeetingLocationDate;

    return {
        email: record?.meeting?.email || record?.meeting?.decisionBody?.email || null,
        startTime: when?.startTime ? torontoTime(when.startTime) : '',
        endTime: when?.endTime ? torontoTime(when.endTime) : '',
        location: when?.location?.locationName ? cleanLocation(when.location.locationName) : '',
        items: items.map(i => ({
            reference: `${i.nativeTermYear}.${i.referenceNumber}`,
            title: i.agendaItemTitle,
            wards: i.wards || null,
            inCamera: i.inCamera === 'Y',
            url: `https://secure.toronto.ca/council/agenda-item.do?item=${i.nativeTermYear}.${i.referenceNumber}`,
        })),
    };
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
    // ── Load existing data for merging ───────────────────────────────────────
    let existingByKey = {};
    if (fs.existsSync(DATA_PATH)) {
        try {
            const existing = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
            existing.forEach(m => {
                // Key: meetingReference if we have it, else committee+date+meetingNumber
                const key = m.meetingReference ?? `${m.committee}|${m.date}|${m.meetingNumber}`;
                existingByKey[key] = m;
            });
            console.log(`📂 Loaded ${Object.keys(existingByKey).length} existing meetings to merge against`);
        } catch { /* ignore parse errors, start fresh */ }
    }

    // ── Decision bodies ───────────────────────────────────────────────────────
    console.log('\n🏛  Fetching TMMIS decision body lists...');
    const bodyIdsByTerm = {};
    for (const term of TERMS) bodyIdsByTerm[term] = await fetchDecisionBodyIds(TERM_IDS[term]);

    // ── CSV download ──────────────────────────────────────────────────────────
    console.log('\n📥 Downloading meeting schedule CSV...');
    const csvResponse = await fetch(CSV_URL);
    if (!csvResponse.ok) throw new Error(`HTTP ${csvResponse.status}`);
    const text = await csvResponse.text();

    const rows = parseCSV(text);
    console.log(`   ${rows.length.toLocaleString()} total meeting rows`);

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayStr = today.toISOString().slice(0, 10);
    const cutoff = new Date(today);
    cutoff.setDate(cutoff.getDate() + LOOKAHEAD_DAYS);
    const earliest = new Date(today);
    earliest.setDate(earliest.getDate() - LOOKBACK_DAYS);

    const meetings = [];

    for (const row of rows) {
        const term = row['Term'] || '';
        if (!bodyIdsByTerm[term]) continue;
        const committee = row['Committee'] || '';
        // Include any committee that exists in TMMIS (covers all boards/committees)
        if (!committee) continue;

        const dateStr = row['Date'] || '';
        if (!dateStr) continue;

        const date = new Date(dateStr + 'T12:00:00');
        if (isNaN(date.getTime())) continue;
        if (date < earliest || date > cutoff) continue;

        meetings.push({
            committee,
            date: dateStr,
            displayDate: formatDisplayDate(dateStr),
            startTime: row['Start Time'] || '',
            endTime: row['End Time'] || '',
            location: cleanLocation(row['Location'] || ''),
            meetingNumber: parseInt(row['MTG #']) || null,
            isCouncil: committee === 'City Council',
            term,
        });
    }

    // ── Upcoming meetings TMMIS lists but the CSV doesn't yet ────────────────
    const listed = new Set(meetings.map(m => `${m.term}|${m.committee}|${m.meetingNumber}`));
    let added = 0;
    for (const term of TERMS) {
        for (const [committee, decisionBodyId] of Object.entries(bodyIdsByTerm[term])) {
            for (const r of await getBodyMeetings(decisionBodyId)) {
                const dateStr = r.meetingDate ? torontoDate(r.meetingDate) : '';
                if (!dateStr || dateStr < todayStr || new Date(dateStr + 'T12:00:00') > cutoff) continue;
                if (listed.has(`${term}|${committee}|${r.meetingNumber}`)) continue;
                listed.add(`${term}|${committee}|${r.meetingNumber}`);
                meetings.push({
                    committee,
                    date: dateStr,
                    displayDate: formatDisplayDate(dateStr),
                    startTime: '',
                    endTime: '',
                    location: '',
                    meetingNumber: r.meetingNumber,
                    isCouncil: committee === 'City Council',
                    term,
                });
                added++;
            }
            await new Promise(r => setTimeout(r, 200));
        }
    }
    if (added) console.log(`   Added ${added} upcoming meetings listed in TMMIS but not yet in the CSV`);

    meetings.sort((a, b) => {
        const dateDiff = a.date.localeCompare(b.date);
        if (dateDiff !== 0) return dateDiff;
        return a.startTime.localeCompare(b.startTime);
    });

    // ── Enrich with TMMIS agenda items (skip if already fetched) ─────────────

    console.log(`\n📋 Fetching agendas for ${meetings.length} meetings (past ${LOOKBACK_DAYS}d → next ${LOOKAHEAD_DAYS}d)...`);

    for (const meeting of meetings) {
        const decisionBodyId = bodyIdsByTerm[meeting.term]?.[meeting.committee];
        if (!decisionBodyId || !meeting.meetingNumber) continue;

        // Try to find an existing record we can reuse
        // (we don't have meetingReference yet, so key by committee+date+number)
        const tempKey = `${meeting.committee}|${meeting.date}|${meeting.meetingNumber}`;
        const prior = existingByKey[tempKey];

        // Carry forward existing agenda items for past meetings — no need to re-fetch
        if (prior?.agendaItems?.length > 0 && meeting.date < todayStr) {
            meeting.meetingId        = prior.meetingId;
            meeting.meetingReference = prior.meetingReference;
            meeting.agendaItems      = prior.agendaItems;
            if (prior.email) meeting.email = prior.email;
            meeting.sourceUrl        = `https://secure.toronto.ca/council/#/committees/${decisionBodyId}/${prior.meetingId}`;
            process.stdout.write(`   ${meeting.committee} #${meeting.meetingNumber} [cached ${prior.agendaItems.length} items]\n`);
            continue;
        }

        process.stdout.write(`   ${meeting.committee} #${meeting.meetingNumber}… `);
        try {
            const meta = await getMeetingMeta(decisionBodyId, meeting.meetingNumber);
            if (!meta) { console.log('no meetingId'); continue; }

            meeting.meetingId = meta.meetingId;
            meeting.meetingReference = meta.meetingReference;
            meeting.sourceUrl = `https://secure.toronto.ca/council/#/committees/${decisionBodyId}/${meta.meetingId}`;

            // Also rekey the prior lookup now that we have the reference
            const refKey = meta.meetingReference;
            const refPrior = existingByKey[refKey];
            if (refPrior?.agendaItems?.length > 0 && meeting.date < todayStr) {
                meeting.agendaItems = refPrior.agendaItems;
                if (refPrior.email) meeting.email = refPrior.email;
                console.log(`[cached ${refPrior.agendaItems.length} items]`);
                continue;
            }

            const detail = await getMeetingDetail(meta.meetingId);
            meeting.agendaItems = detail.items;
            if (detail.email) meeting.email = detail.email;
            if (!meeting.startTime) meeting.startTime = detail.startTime;
            if (!meeting.endTime) meeting.endTime = detail.endTime;
            if (!meeting.location) meeting.location = detail.location;
            console.log(`${detail.items.length} items`);
        } catch (err) {
            console.log(`✗ ${err.message}`);
        }

        // Be polite
        await new Promise(r => setTimeout(r, 500));
    }

    meetings.forEach(m => { delete m.term; });
    meetings.sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));

    fs.mkdirSync(path.dirname(DATA_PATH), { recursive: true });
    fs.writeFileSync(DATA_PATH, JSON.stringify(meetings, null, 2));

    const withAgenda = meetings.filter(m => m.agendaItems?.length > 0).length;
    const upcomingCount = meetings.filter(m => m.date >= todayStr).length;
    const pastCount = meetings.length - upcomingCount;
    console.log(`\n✅ Written ${meetings.length} meetings (${pastCount} past, ${upcomingCount} upcoming, ${withAgenda} with agendas)`);
    console.log('\n📅 Next 5 upcoming:');
    const nextFive = meetings.filter(m => m.date >= todayStr).slice(0, 5);
    nextFive.forEach(m => console.log(`   ${m.date} — ${m.committee} (${m.agendaItems?.length ?? 0} agenda items)`));

    // Append to refresh log
    const logLine = JSON.stringify({
        ts: new Date().toISOString(),
        script: 'fetch_meetings',
        total: meetings.length,
        past: pastCount,
        upcoming: upcomingCount,
        withAgenda,
        nextMeeting: nextFive[0] ? { date: nextFive[0].date, committee: nextFive[0].committee } : null,
    });
    const logPath = path.join(process.cwd(), 'logs/data-refresh.log');
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    fs.appendFileSync(logPath, logLine + '\n');
}

main().catch(err => { console.error('❌', err.message); process.exit(1); });
