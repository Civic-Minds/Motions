
/**
 * generate_summaries.js
 *
 * Reads motions with a `body` field, calls Gemini API to generate a
 * plain-language summary and extract key financial figures, then writes
 * them back as `summary` and `keyAmounts`.
 *
 * Incremental — skips motions that already have both fields set.
 *
 * Usage:
 *   node --env-file=.env scripts/generate_summaries.js
 *   node --env-file=.env scripts/generate_summaries.js --limit=5
 *   node --env-file=.env scripts/generate_summaries.js --force
 *   node --env-file=.env scripts/generate_summaries.js --fill-amounts
 *     (backfill keyAmounts only for motions that already have a summary)
 */

import { GoogleGenAI } from '@google/genai';
import fs from 'fs';
import path from 'path';

const args = Object.fromEntries(
  process.argv.slice(2)
    .filter(a => a.startsWith('--'))
    .map(a => { const [k, v] = a.slice(2).split('='); return [k, v ?? true]; })
);

const CITY = args.city ?? (args.vancouver ? 'vancouver' : 'toronto');
const CITY_NAME = CITY[0].toUpperCase() + CITY.slice(1);
const DATA_PATH  = path.join(process.cwd(), CITY === 'toronto' ? 'public/data/motions.json' : `public/data/${CITY}/motions.json`);
const CACHE_PATH = path.join(process.cwd(), CITY === 'toronto' ? 'scripts/cache/summaries_cache.json' : `scripts/cache/${CITY}_summaries_cache.json`);
const LIMIT       = args['limit']        ? parseInt(args['limit'], 10) : Infinity;
const FORCE       = !!args['force'];
const FILL_AMOUNTS = !!args['fill-amounts'];
// --historical: motions from a past council term. Without this, the model
// describes them as current ("for the current term").
const HISTORICAL_NOTE = args['historical']
  ? '\nThis motion is from a past council term, not the current one. Write in the past tense and never call it, its members or its term "current".\n'
  : '';
const SAVE_EVERY  = 10;
// --delay=<seconds> between batches (default 10: Gemini free-tier pace) and
// --concurrency=<n> requests per batch (default 1). Paid keys can go faster.
const DELAY_MS    = args['delay'] !== undefined ? Math.round(parseFloat(args['delay']) * 1000) : 10000;
const CONCURRENCY = args['concurrency'] ? Math.max(1, parseInt(args['concurrency'], 10)) : 1;

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// ─── Prompts ──────────────────────────────────────────────────────────────────

const SUMMARY_RULES = `You write plain-language summaries of ${CITY_NAME} City Council agenda items for a public transparency app.
Your audience is curious ${CITY_NAME} residents with no legal or government background.

Summary rules:
- 2-3 sentences max, no bullet points
- Say what the city actually decided or is deciding, and why it matters to residents
- Avoid jargon: say "property tax" not "levied rate", "approved" not "carried"
- Do not start with "The City Council" — vary the opener
- Do not mention vote counts or procedural details`;

const SIGNIFICANCE_RULES = `significance rules:
- Return a single integer 0–100 reflecting the motion's civic impact on ${CITY_NAME} residents
- Use these bands as a guide:
  · 0–5:   Pure procedural (by-law confirmations, call to order, order paper, minor commemorations)
  · 6–15:  Hyper-local single property (tree removals, fence exemptions, one traffic signal, lane naming)
  · 16–30: Routine local (single-property zoning, OLT settlements, minor contracts, heritage listings)
  · 31–50: Moderate (multi-property rezonings, ward-level infrastructure, program updates)
  · 51–65: City-wide moderate (notable policy changes, new programs, transit priority lanes)
  · 66–80: High (major policy shifts, large budgets $50M+, significant transit, provincial relations)
  · 81–100: Critical (City Budget, subway agreements, fundamental governance changes)`;

const AMOUNTS_RULES = `keyAmounts rules:
- Return at most 2 entries — the most meaningful financial figures only
- Each entry has shape: { "label": "...", "value": <number>, "unit": "...", "type": "..." }
- Label: 3-5 words, plain language (e.g. "Projected annual revenue", "Capital investment", "Property tax increase")
- Value + unit:
  · Dollar amounts → value is integer dollars, unit is "$" (e.g. 138000000 / "$")
  · Percentage changes (tax rate, fee increase) → value is the number, unit is "%" (e.g. 2.9 / "%")
  · Pick whichever unit makes the figure most immediately understandable to a resident
- Type: one of "cost" | "revenue" | "investment" | "grant" | "tax_rate" | "threshold" | "other"
  · cost = money the city spends on a program or service
  · revenue = money the city collects or receives
  · investment = one-time capital spend (infrastructure, construction)
  · grant = money given to or received from another government level
  · tax_rate = a percentage change to a tax or fee
  · threshold = a dollar cutoff (property price, income limit)
  · other = anything else
- If there are no meaningful financial figures, return an empty array []
- Do NOT include incidental numbers, minor fees, or figures already captured by another entry`;

async function summarizeAndExtract(motion) {
  const bodySnippet = motion.body.slice(0, 3000);

  const prompt = `${SUMMARY_RULES}
${HISTORICAL_NOTE}
${SIGNIFICANCE_RULES}

${AMOUNTS_RULES}

Respond with ONLY valid JSON in this exact shape — no markdown, no extra text:
{
  "summary": "...",
  "significance": 42,
  "keyAmounts": [
    { "label": "Property tax increase", "value": 2.9, "unit": "%", "type": "tax_rate" },
    { "label": "Capital investment", "value": 450000000, "unit": "$", "type": "investment" }
  ]
}

Title: ${motion.title}
Date: ${motion.date}
Status: ${motion.status}

Agenda text:
${bodySnippet}`;

  const response = await ai.models.generateContent({
    model: 'gemini-2.5-flash',
    contents: prompt,
  });

  const raw = response.text.trim().replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '');
  const parsed = JSON.parse(raw);

  return {
    summary: typeof parsed.summary === 'string' ? parsed.summary.trim() : null,
    significance: typeof parsed.significance === 'number' ? Math.round(Math.min(100, Math.max(0, parsed.significance))) : null,
    keyAmounts: Array.isArray(parsed.keyAmounts) ? parsed.keyAmounts : [],
  };
}

async function extractAmountsOnly(motion) {
  // Use body if available; fall back to summary (body is stripped after pipeline runs)
  const context = motion.body
    ? `Agenda text:\n${motion.body.slice(0, 3000)}`
    : `Plain-language summary (full agenda text not available):\n${motion.summary}`;

  const prompt = `${AMOUNTS_RULES}

Respond with ONLY valid JSON — an array, no markdown, no extra text:
[
  { "label": "Property tax increase", "value": 2.9, "unit": "%", "type": "tax_rate" },
  { "label": "Capital investment", "value": 450000000, "unit": "$", "type": "investment" }
]

Title: ${motion.title}

${context}`;

  const response = await ai.models.generateContent({
    model: 'gemini-2.5-flash',
    contents: prompt,
  });

  const raw = response.text.trim().replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '');
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed : [];
}

function saveCache(motions) {
  const existing = fs.existsSync(CACHE_PATH)
    ? JSON.parse(fs.readFileSync(CACHE_PATH, 'utf8'))
    : {};
  for (const m of motions) {
    if (m.summary !== undefined || m.keyAmounts !== undefined) {
      existing[m.id] = { summary: m.summary, keyAmounts: m.keyAmounts, significance: m.significance };
    }
  }
  fs.writeFileSync(CACHE_PATH, JSON.stringify(existing, null, 2));
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  if (!process.env.GEMINI_API_KEY) {
    console.error('❌  GEMINI_API_KEY not set');
    process.exit(1);
  }

  const motions = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));

  const targets = FILL_AMOUNTS
    ? motions.filter(m => m.summary && (FORCE || m.keyAmounts === undefined))
    : motions.filter(m => m.body && (FORCE || (!m.summary || m.keyAmounts === undefined)));

  const limited = targets.slice(0, LIMIT);

  const mode = FILL_AMOUNTS ? 'fill-amounts' : 'summarize+extract';
  console.log(`📝 ${limited.length} motions to process (mode: ${mode})`);
  if (limited.length === 0) { console.log('Nothing to do.'); return; }

  let done = 0, failed = 0;

  const indexById = new Map(motions.map((m, i) => [m.id, i]));
  let started = 0;

  async function processOne(motion) {
    const label = `[${++started}/${limited.length}] ${motion.id} — ${motion.title.slice(0, 50)}…`;
    try {
      const idx = indexById.get(motion.id);
      if (FILL_AMOUNTS) {
        motions[idx].keyAmounts = await extractAmountsOnly(motion);
      } else {
        const { summary, significance, keyAmounts } = await summarizeAndExtract(motion);
        if (summary) motions[idx].summary = summary;
        if (significance !== null) {
          motions[idx].significance = significance;
          motions[idx].trivial = significance < 25;
        }
        motions[idx].keyAmounts = keyAmounts;
      }
      console.log(`${label} ✓`);
      done++;
    } catch (err) {
      console.log(`${label} ✗ ${err.message}`);
      failed++;
    }
  }

  for (let i = 0; i < limited.length; i += CONCURRENCY) {
    const before = done;
    await Promise.all(limited.slice(i, i + CONCURRENCY).map(processOne));
    if (Math.floor(done / SAVE_EVERY) > Math.floor(before / SAVE_EVERY)) {
      fs.writeFileSync(DATA_PATH, JSON.stringify(motions, null, 2));
      saveCache(motions);
      console.log(`   💾 Saved (${done} done)`);
    }
    if (DELAY_MS && i + CONCURRENCY < limited.length) await new Promise(r => setTimeout(r, DELAY_MS));
  }

  fs.writeFileSync(DATA_PATH, JSON.stringify(motions, null, 2));
  saveCache(motions);
  console.log(`\n✅ Done — ${done} processed, ${failed} failed`);
  console.log(`   With summary:    ${motions.filter(m => m.summary).length}`);
  console.log(`   With keyAmounts: ${motions.filter(m => m.keyAmounts !== undefined).length}`);
}

main().catch(err => { console.error(err); process.exit(1); });
