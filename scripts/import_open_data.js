/**
 * import_open_data.js
 *
 * Downloads the Toronto Open Data City Council voting record CSV and converts
 * it to the motions.json schema used by the frontend.
 *
 * Significance score (0–100) is computed per motion from five signals:
 *   1. Vote margin       — how contested was the vote?
 *   2. Outcome           — defeated/referred score higher than unanimous adopted
 *   3. Motion complexity — number of distinct motion types (amendments, referrals)
 *   4. Multi-day         — item spanned multiple meeting dates (deferred/recessed)
 *   5. Time spent        — gap to next item within the same meeting session
 *
 * trivial: true when score < 25 (replaces keyword-only boolean classifier)
 *
 * Usage:
 *   node scripts/import_open_data.js [--term=2022-2026] [--merge]
 *
 * Terms: 2022-2026 (default), 2026-2030, 2018-2022, 2014-2018, 2010-2014, 2006-2010
 */

import fetch from 'node-fetch';
import fs from 'fs';
import path from 'path';
import { isAdministrativeTitle } from './lib/topicClassification.js';
import { classifyTorontoTopic } from './lib/torontoClassification.js';
import { applyAdministrativePenalty, computeFlags } from './lib/significance.js';


const DATA_PATH = path.join(process.cwd(), 'public/data/motions.json');
const MERGE_EXISTING = process.argv.includes('--merge');

const TERM_URLS = {
    '2026-2030': 'https://ckan0.cf.opendata.inter.prod-toronto.ca/dataset/7f5232d6-0d2a-4f95-864a-417cbf341cc4/resource/f3177e43-eb5a-43f1-99e3-e252774634cd/download/member-voting-record-2026-2030.csv',
    '2022-2026': 'https://ckan0.cf.opendata.inter.prod-toronto.ca/dataset/7f5232d6-0d2a-4f95-864a-417cbf341cc4/resource/c4feb78c-c867-42a9-b803-7c6d859df969/download/member-voting-record-2022-2026.csv',
    '2018-2022': 'https://ckan0.cf.opendata.inter.prod-toronto.ca/dataset/7f5232d6-0d2a-4f95-864a-417cbf341cc4/resource/373390e9-af88-4b58-a6a4-6863e3606a4b/download/member-voting-record-2018-2022.csv',
    '2014-2018': 'https://ckan0.cf.opendata.inter.prod-toronto.ca/dataset/7f5232d6-0d2a-4f95-864a-417cbf341cc4/resource/11d89d61-24c3-4241-8194-04b22098745e/download/member-voting-record-2014-2018.csv',
    '2010-2014': 'https://ckan0.cf.opendata.inter.prod-toronto.ca/dataset/7f5232d6-0d2a-4f95-864a-417cbf341cc4/resource/6c7dd98b-08d0-4f68-bee7-a0ba77a7da92/download/member-voting-record-2010-2014.csv',
    '2006-2010': 'https://ckan0.cf.opendata.inter.prod-toronto.ca/dataset/7f5232d6-0d2a-4f95-864a-417cbf341cc4/resource/01655cbd-dc66-4339-9f27-891e64413cbf/download/member-voting-record-2006-2010.csv',
};

// ---------------------------------------------------------------------------
// CSV parser
// ---------------------------------------------------------------------------

function parseCSV(text) {
    const records = [];
    let fields = [];
    let current = '';
    let inQuotes = false;

    // Parse records character-by-character so quoted CSV fields may contain
    // commas or line breaks without being mistaken for new records.
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];

        if (ch === '"') {
            if (inQuotes && text[i + 1] === '"') {
                current += '"';
                i++;
            } else {
                inQuotes = !inQuotes;
            }
        } else if (ch === ',' && !inQuotes) {
            fields.push(current.trim());
            current = '';
        } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
            fields.push(current.trim());
            current = '';

            if (ch === '\r' && text[i + 1] === '\n') i++;
            if (fields.some(field => field !== '')) records.push(fields);
            fields = [];
        } else {
            current += ch;
        }
    }

    if (current || fields.length > 0) {
        fields.push(current.trim());
        if (fields.some(field => field !== '')) records.push(fields);
    }

    const headers = records.shift() || [];
    const rows = [];
    for (const values of records) {
        if (values.length >= headers.length) {
            const obj = {};
            headers.forEach((h, j) => obj[h.trim()] = values[j] || '');
            rows.push(obj);
        }
    }
    return rows;
}

// ---------------------------------------------------------------------------
// Classification
// ---------------------------------------------------------------------------

const WARD_KEYWORDS = {
    '1':  ['Etobicoke North', 'Rexdale', 'Thistletown'],
    '2':  ['Etobicoke Centre', 'Islington', 'Kingsway'],
    '3':  ['Etobicoke-Lakeshore', 'Mimico', 'Long Branch', 'Humber Bay'],
    '4':  ['Parkdale-High Park', 'Roncesvalles', 'Sunnyside'],
    '5':  ['York South-Weston', 'Mount Dennis', 'Weston'],
    '6':  ['York Centre', 'Bathurst Manor', 'Lawrence Heights', 'Clanton Park'],
    '7':  ['Humber River', 'Black Creek', 'Jane and Finch', 'Downsview', 'Glenfield'],
    '8':  ['Eglinton-Lawrence', 'Lawrence Park'],
    '9':  ['Davenport', 'Corso Italia'],
    '10': ['Spadina-Fort York', 'Front Street', 'Liberty Village', 'Harbourfront'],
    '11': ['University-Rosedale', 'Annex', 'Yorkville', 'Rosedale'],
    '12': ["Toronto-St. Paul's", 'Deer Park', 'Casa Loma'],
    '13': ['Toronto Centre', 'Dundas', 'Sherbourne', 'Cabbagetown', 'St. Lawrence', 'Regent Park'],
    '14': ['Toronto-Danforth', 'Leslieville', 'Riverdale', 'Greektown'],
    '15': ['Don Valley West', 'Redpath', 'Leaside', 'Thorncliffe Park'],
    '16': ['Don Valley East', 'Flemingdon Park'],
    '17': ['Don Valley North', 'Seneca Heights', 'Bayview Village', 'Victoria Village'],
    '18': ['Willowdale', 'North York Centre'],
    '19': ['Beaches-East York', 'The Beach'],
    '20': ['Scarborough Southwest', 'West Hill', 'Centennial', 'Port Union'],
    '21': ['Scarborough Centre', 'Kennedy Park', 'Wexford', 'Ionview'],
    '22': ['Scarborough-Agincourt', 'Tam O\'Shanter', 'Sullivan'],
    '23': ['Scarborough North', 'Milliken', 'Steeles-L\'Amoreaux'],
    '24': ['Scarborough-Guildwood', 'Guildwood', 'Morningside'],
    '25': ['Scarborough-Rouge Park', 'Rouge', 'Malvern'],
};

const classifyTopic = classifyTorontoTopic;

function classifyWard(title) {
    for (const [w, keywords] of Object.entries(WARD_KEYWORDS)) {
        if (keywords.some(k => title.toLowerCase().includes(k.toLowerCase()))) return w;
    }
    return 'City';
}

function parseStatus(result, motionType = '') {
    if (!result) return 'Adopted';
    const lower = result.toLowerCase();
    const type  = motionType.toLowerCase();
    if (lower.includes('carried') || lower.includes('adopted')) {
        if (type.includes('refer')) return 'Referred';
        if (type.includes('defer')) return 'Deferred';
        return 'Adopted';
    }
    if (lower.includes('lost') || lower.includes('defeated') || lower.includes('failed')) return 'Lost';
    if (lower.includes('referred')) return 'Referred';
    return 'Adopted';
}

function parseTimestamp(dateStr) {
    // Date-only source values are calendar dates, not timestamps. Parsing
    // them as ISO dates at local midnight shifts them back a day in western
    // time zones (e.g. 2026-07-09 becomes July 8 in Toronto).
    const normalized = dateStr.trim().replace(/ [AP]M$/, '');
    const dateOnly = normalized.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (dateOnly) {
        return new Date(Date.UTC(
            Number(dateOnly[1]),
            Number(dateOnly[2]) - 1,
            Number(dateOnly[3]),
        ));
    }
    return new Date(normalized);
}

function formatDate(dateStr) {
    const d = parseTimestamp(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
    });
}

// Terms up to 2022-2026 drop the year prefix ("2026.CC43.1" -> "CC43.1"); those
// IDs are already in live URLs. Item numbers restart each term, so from
// 2026-2030 on the full reference ("2027.CC1.2") is kept to stay unique.
const KEEP_YEAR_PREFIX_FROM_TERM = '2026-2030';
let keepYearPrefix = false;
// 2018-2022 only: item numbers also used in 2022-2026 keep their prefix.
let reusedItemNumbers = null;
const MEETING_DATES_2018_PATH = path.join(process.cwd(), 'scripts/data/toronto_2018_2022_meeting_dates.json');

function formatId(agendaItemNum) {
    const parts = agendaItemNum.split('.');
    if (!keepYearPrefix && parts.length >= 2 && /^\d{4}$/.test(parts[0])) {
        const stripped = parts.slice(1).join('.');
        if (!reusedItemNumbers?.has(stripped)) return stripped;
    }
    return agendaItemNum;
}

// ---------------------------------------------------------------------------
// Significance score
// ---------------------------------------------------------------------------

/**
 * Compute a 0–100 significance score from five observable signals.
 *
 * @param {object} votes         - { "Name": "YES"|"NO"|"ABSENT" }
 * @param {string} status        - "Adopted" | "Defeated" | "Referred"
 * @param {number} motionTypes   - count of distinct motion types voted on
 * @param {boolean} multiDay     - item spanned multiple calendar dates
 * @param {number|null} minutes  - estimated time spent (null if unknown)
 * @param {string} title         - motion title (for routine keyword check)
 */
function computeSignificance(votes, status, motionTypes, multiDay, minutes, title) {
    const vals = Object.values(votes);
    const yes = vals.filter(v => v === 'YES').length;
    const no  = vals.filter(v => v === 'NO').length;
    const total = yes + no;

    let score = 0;

    // 1. Vote margin (0–25 pts) — how contested?
    if (total >= 5) {
        const contestRatio = 1 - (Math.abs(yes - no) / total); // 1 = tied, 0 = unanimous
        score += Math.round(contestRatio * 25);
    }

    // 2. Outcome (0–20 pts)
    if (status === 'Lost') score += 20;
    else if (status === 'Referred') score += 10;
    else if (no > 0) score += 5; // adopted but contested

    // 3. Motion complexity (0–20 pts) — amendments/referrals = more debate
    if (motionTypes >= 3) score += 20;
    else if (motionTypes === 2) score += 12;
    // 1 type = 0 pts

    // 4. Multi-day (0–15 pts) — deferred or recessed across meeting dates
    if (multiDay) score += 15;

    // 5. Time spent (0–20 pts)
    if (minutes !== null) {
        if (minutes >= 45) score += 20;
        else if (minutes >= 20) score += 14;
        else if (minutes >= 10) score += 8;
        else if (minutes >= 3) score += 3;
        // < 3 min = 0 pts
    }

    // High-importance keyword boost
    const lower = title.toLowerCase();
    const HIGH_IMPORTANCE = [
        'budget', 'property tax', 'tax rate', 'levy', 'bylaw', 'zoning',
        'official plan', 'development charge', 'expropriat', 'billion',
        'million', 'housing accelerator', 'rent', 'shelter', 'transit',
        'police', 'fire', 'emergency', 'climate', 'declaration',
    ];
    if (HIGH_IMPORTANCE.some(k => lower.includes(k))) score += 20;

    return applyAdministrativePenalty(score, title);
}

function slugifyType(type) {
    return type.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function normalizeVotes(councillorVotes) {
    const votes = {};
    for (const [name, vote] of councillorVotes) {
        if (vote === 'Yes') votes[name] = 'YES';
        else if (vote === 'No') votes[name] = 'NO';
        else if (vote === 'Absent') votes[name] = 'ABSENT';
    }
    return votes;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
    const termArg = process.argv.find(a => a.startsWith('--term='))?.split('=')[1] || '2022-2026';
    const url = TERM_URLS[termArg];
    keepYearPrefix = termArg >= KEEP_YEAR_PREFIX_FROM_TERM;
    if (!url) {
        console.error(`Unknown term "${termArg}". Valid: ${Object.keys(TERM_URLS).join(', ')}`);
        process.exit(1);
    }

    console.log(`📥 Downloading voting records for ${termArg}...`);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`);
    const text = await response.text();

    console.log('🔍 Parsing CSV...');
    const rows = parseCSV(text);
    console.log(`   ${rows.length.toLocaleString()} vote records`);

    if (termArg === '2018-2022') {
        // The City's 2018-2022 file leaves Date/Time blank on most rows; use
        // the meeting date from TMMIS (build_toronto_2018_meeting_dates.js).
        // Bills, member motions, etc. (2019.MM3) sit inside council meeting CC3.
        const meetingDates = JSON.parse(fs.readFileSync(MEETING_DATES_2018_PATH, 'utf8'));
        let filled = 0;
        for (const row of rows) {
            if (row['Date/Time']) continue;
            const meeting = (row['Agenda Item #'] || '').match(/^(\d{4})\.([A-Z]+)(\d+)\./);
            if (!meeting) continue;
            const date = meetingDates[`${meeting[1]}.${meeting[2]}${meeting[3]}`] ?? meetingDates[`${meeting[1]}.CC${meeting[3]}`];
            if (date) { row['Date/Time'] = date; filled++; }
        }
        console.log(`   Filled ${filled.toLocaleString()} blank dates from TMMIS meeting dates`);

        // Item numbers restart each term. Where a 2018-2022 number is reused in
        // 2022-2026, keep the year prefix ("2019.CC1.2") so the two don't
        // overwrite each other; other 2018-2022 IDs stay as they are in URLs.
        const nextTermText = await (await fetch(TERM_URLS['2022-2026'])).text();
        reusedItemNumbers = new Set(parseCSV(nextTermText).map(row => formatId(row['Agenda Item #'] || '')));
        console.log(`   ${reusedItemNumbers.size.toLocaleString()} item numbers in use by 2022-2026`);
    }

    // Track which agenda items reached City Council (final binding vote)
    const councilItemKeys = new Set(
        rows.filter(r => r['Committee'] === 'City Council').map(r => r['Agenda Item #'])
    );
    console.log(`   ${councilItemKeys.size.toLocaleString()} items reached City Council`);

    // Include ALL rows, but for items that reached City Council, only keep
    // the City Council rows (final vote wins over committee vote).
    const filteredRows = rows.filter(r =>
        r['Committee'] === 'City Council' ||
        !councilItemKeys.has(r['Agenda Item #'])
    );
    console.log(`   ${filteredRows.length.toLocaleString()} rows after deduplication`);

    // -----------------------------------------------------------------------
    // Pass 1: Build item map with full signal data
    // votesByType: Map<motionType, { meta, councillorVotes: Map<name, vote> }>
    // -----------------------------------------------------------------------
    const itemMap = new Map();

    for (const row of filteredRows) {
        const key = row['Agenda Item #'];
        if (!itemMap.has(key)) {
            itemMap.set(key, {
                meta: row,
                committee: row['Committee'] || '',
                motionTypesSeen: new Set(),
                meetingDates: new Set(),
                timestamps: [],
                votesByType: new Map(),
            });
        }
        const entry = itemMap.get(key);

        const rowType = (row['Motion Type'] || '').trim();

        // Prefer "Adopt Item" metadata for item-level title/date
        if (rowType === 'Adopt Item' && entry.meta['Motion Type'] !== 'Adopt Item') {
            entry.meta = row;
        }

        // Store committee name from CSV
        if (!entry.committee) entry.committee = row['Committee'] || '';

        // Track per-type votes independently
        if (!entry.votesByType.has(rowType)) {
            entry.votesByType.set(rowType, { meta: row, councillorVotes: new Map() });
        }
        const typeEntry = entry.votesByType.get(rowType);
        const name = `${row['First Name']} ${row['Last Name']}`.trim();
        typeEntry.councillorVotes.set(name, row['Vote']);

        // Track signal data at item level
        entry.motionTypesSeen.add(rowType);
        const dateOnly = (row['Date/Time'] || '').split(' ')[0];
        if (dateOnly) entry.meetingDates.add(dateOnly);

        const ts = parseTimestamp(row['Date/Time']);
        if (!isNaN(ts.getTime())) entry.timestamps.push(ts);
    }

    console.log(`   ${itemMap.size.toLocaleString()} unique agenda items`);

    // -----------------------------------------------------------------------
    // Pass 2: Compute time-spent per item using within-session timestamp gaps
    // -----------------------------------------------------------------------
    // Group items by their earliest meeting date, sort by earliest timestamp,
    // then assign each item the gap to the next item (capped at 90 min).
    const byDate = new Map();
    for (const [key, entry] of itemMap) {
        const dates = [...entry.meetingDates].sort();
        const sessionDate = dates[0] || 'unknown';
        if (!byDate.has(sessionDate)) byDate.set(sessionDate, []);
        const earliestTs = entry.timestamps.length
            ? new Date(Math.min(...entry.timestamps.map(t => t.getTime())))
            : null;
        byDate.get(sessionDate).push({ key, earliestTs });
    }

    const timeSpentMap = new Map(); // key → minutes
    for (const items of byDate.values()) {
        const sorted = items
            .filter(i => i.earliestTs)
            .sort((a, b) => a.earliestTs - b.earliestTs);

        for (let i = 0; i < sorted.length; i++) {
            const next = sorted[i + 1];
            if (next) {
                const diffMs = next.earliestTs - sorted[i].earliestTs;
                const diffMin = diffMs / 60000;
                // Cap at 90 min to ignore session breaks / lunch
                timeSpentMap.set(sorted[i].key, Math.min(diffMin, 90));
            }
            // Last item of the day: no gap available
        }
    }

    // -----------------------------------------------------------------------
    // Pass 3: Build motion objects with significance scores
    // Items with multiple motion types emit one entry per type:
    //   - Primary (Adopt Item, or first Adopted result): id = baseId, no parentId
    //   - Others: id = baseId-slugifiedType, parentId = baseId
    // -----------------------------------------------------------------------
    const motions = [];
    let multiVoteItems = 0;

    for (const [itemNum, { meta, motionTypesSeen, meetingDates, committee, votesByType }] of itemMap) {
        const title = (meta['Agenda Item Title'] || '').trim() || 'Untitled';
        const multiDay = meetingDates.size > 1;
        const minutes  = timeSpentMap.get(itemNum) ?? null;
        const baseId   = formatId(itemNum);

        // Determine primary motion type — prefer the final adoption vote
        const ADOPT_PRIORITY = ['Adopt Item', 'Adopt Item as Amended', 'Adopt Order Paper as Amended'];
        let primaryType = null;
        for (const preferred of ADOPT_PRIORITY) {
            if (votesByType.has(preferred)) { primaryType = preferred; break; }
        }
        if (!primaryType) {
            for (const [type, typeEntry] of votesByType) {
                if (parseStatus(typeEntry.meta['Result'], type) === 'Adopted') { primaryType = type; break; }
            }
        }
        if (!primaryType) primaryType = [...votesByType.keys()][0];

        const isMulti = votesByType.size > 1;
        if (isMulti) multiVoteItems++;

        for (const [motionType, typeEntry] of votesByType) {
            const isPrimary = motionType === primaryType;
            const id       = isPrimary ? baseId : `${baseId}-${slugifyType(motionType)}`;
            const parentId = isMulti && !isPrimary ? baseId : undefined;

            const votes  = normalizeVotes(typeEntry.councillorVotes);
            const status = parseStatus(typeEntry.meta['Result'], motionType);

            const significance = computeSignificance(
                votes,
                status,
                motionTypesSeen.size,
                multiDay,
                minutes,
                title
            );

            const entry = {
                id,
                date: formatDate(typeEntry.meta['Date/Time'] || meta['Date/Time']),
                title,
                status,
                resultText: (typeEntry.meta['Result'] || '').trim(),
                committee,
                topic: classifyTopic(title),
                trivial: significance < 25,
                administrative: isAdministrativeTitle(title),
                significance,
                ward: classifyWard(title),
                scope: classifyWard(title) === 'City' ? 'citywide' : 'ward',
                url: `https://secure.toronto.ca/council/agenda-item.do?item=${itemNum}`,
                votes,
                flags: computeFlags(votes, status, significance),
            };

            if (isMulti) entry.motionType = motionType;
            if (parentId !== undefined) entry.parentId = parentId;

            motions.push(entry);
        }
    }

    // Preserve enriched fields from two sources:
    // 1. motions.json (if present) — covers all PRESERVE fields; populated by Blob download in CI
    //    or left over from a previous local run.
    // 2. summaries_cache.json (committed to git) — covers summary/keyAmounts only; protects local
    //    runs where no Blob download step exists. Applied unconditionally so it works even when
    //    motions.json is absent.
    const PRESERVE = ['summary', 'keyAmounts', 'notabilityRank', 'mover', 'seconder', 'body', 'locations', 'scope', 'backgroundFiles', 'declaredInterests', 'significance', 'trivial', 'flags'];
const CACHE_PATH = path.join(process.cwd(), 'scripts/cache/summaries_cache.json');
const summariesCache = fs.existsSync(CACHE_PATH)
        ? JSON.parse(fs.readFileSync(CACHE_PATH, 'utf8'))
        : {};
    const MANUAL_TORONTO_SUMMARIES_PATH = path.join(process.cwd(), 'scripts/data/toronto_2019_2022_summaries.json');
    const manualTorontoSummaries = fs.existsSync(MANUAL_TORONTO_SUMMARIES_PATH)
        ? JSON.parse(fs.readFileSync(MANUAL_TORONTO_SUMMARIES_PATH, 'utf8'))
        : {};

    if (fs.existsSync(DATA_PATH)) {
        const existing = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
        const existingMap = Object.fromEntries(existing.map(m => [m.id, m]));
        for (const motion of motions) {
            const prev = existingMap[motion.id];
            if (prev) {
                for (const field of PRESERVE) {
                    if (prev[field] !== undefined) motion[field] = prev[field];
                }
            }
        }
    }

    // Cache always applies — even when motions.json doesn't exist yet (e.g. fresh CI checkout)
    for (const motion of motions) {
        const cached = summariesCache[motion.id];
        if (cached) {
            if (cached.summary !== undefined) motion.summary = cached.summary;
            if (cached.keyAmounts !== undefined) motion.keyAmounts = cached.keyAmounts;
            if (cached.significance !== undefined) {
                motion.significance = cached.significance;
                motion.trivial = cached.significance < 25;
            }
        }
    }

    // Historical Toronto summaries are written by hand and kept in a tracked
    // source file. Apply them after the general cache so they cannot be
    // replaced by an older generated summary during a refresh.
    for (const motion of motions) {
        if (manualTorontoSummaries[motion.id]) {
            motion.summary = manualTorontoSummaries[motion.id];
        }
    }

    // Preserve motions from older terms when refreshing the current term. The
    // newly imported term wins for duplicate IDs so corrected current records
    // replace their previous versions.
    if (MERGE_EXISTING && fs.existsSync(DATA_PATH)) {
        const importedIds = new Set(motions.map(motion => motion.id));
        const existing = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
        // 2018-2022 items whose number was reused in 2022-2026 now carry a year
        // prefix; drop their older copies stored under the bare ID. Those copies
        // have no date (the City's file left it blank), unlike 2022-2026 motions.
        const reprefixed = new Set([...importedIds].filter(id => /^\d{4}\./.test(id)).map(id => id.replace(/^\d{4}\./, '')));
        const retained = existing.filter(motion => !importedIds.has(motion.id)
            && !(termArg === '2018-2022' && reprefixed.has(motion.id) && !motion.date));
        motions.push(...retained);
        console.log(`   Preserved ${retained.length.toLocaleString()} existing motions from other terms`);
    }

    // Sort newest first
    motions.sort((a, b) => new Date(b.date) - new Date(a.date));

    fs.mkdirSync(path.dirname(DATA_PATH), { recursive: true });
    fs.writeFileSync(DATA_PATH, JSON.stringify(motions, null, 2));

    // Stats
    const trivialCount  = motions.filter(m => m.trivial).length;
    const adoptedCount  = motions.filter(m => m.status === 'Adopted').length;
    const scores        = motions.map(m => m.significance).sort((a, b) => a - b);
    const median        = scores[Math.floor(scores.length / 2)];
    const highSig       = motions.filter(m => m.significance >= 60).length;

    console.log(`\n✅ Written ${motions.length.toLocaleString()} motions to ${DATA_PATH}`);
    console.log(`   ${multiVoteItems.toLocaleString()} agenda items had multiple votes (split into sub-entries)`);
    console.log(`   ${adoptedCount.toLocaleString()} adopted · ${(motions.length - adoptedCount).toLocaleString()} defeated/referred`);
    console.log(`   ${trivialCount.toLocaleString()} trivial (score < 25) · ${highSig.toLocaleString()} high-significance (score ≥ 60)`);
    console.log(`   Significance — median: ${median} · min: ${scores[0]} · max: ${scores[scores.length - 1]}`);
    console.log(`\n   Note: mover/seconder not in Open Data CSV.`);
    console.log(`         Run fetch_motions.js to enrich individual items from TMMIS.\n`);

    // Show top 10 most significant motions
    const top10 = [...motions].sort((a, b) => b.significance - a.significance).slice(0, 10);
    console.log('🔥 Top 10 by significance:');
    top10.forEach(m => console.log(`   [${m.significance}] ${m.date} — ${m.title.slice(0, 65)}`));

    // Append to refresh log
    const primaryMotions = motions.filter(m => !m.parentId);
    const withSummary = primaryMotions.filter(m => m.summary).length;
    const newest = primaryMotions[0];
    const logLine = JSON.stringify({
        ts: new Date().toISOString(),
        script: 'import_open_data',
        total: motions.length,
        primary: primaryMotions.length,
        withSummary,
        missingSummary: primaryMotions.length - withSummary,
        newestMotion: newest ? { id: newest.id, date: newest.date } : null,
    });
    const logPath = path.join(process.cwd(), 'logs/data-refresh.log');
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    fs.appendFileSync(logPath, logLine + '\n');
}

main().catch(err => { console.error('❌', err.message); process.exit(1); });
