/**
 * Schreibt data/archive.json aus den Speiseplänen seit Januar 2026.
 *
 * Aufruf: node scripts/update-archive.mjs
 *
 * Geschrieben wird nur, wenn der Abruf vollständig war und sich außer dem Zeitstempel etwas geändert hat.
 * Bei jedem Fehler bleibt die vorhandene Datei unverändert und das Skript endet mit Code 1.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { CANTEENS } from '../data/canteens.js';
import { buildArchive, isValidArchive } from '../src/lib/archive.js';
import { getBerlinTodayDate } from '../src/lib/dates.js';

const FIRST_MONTH = '2026-01';
const LOOKAHEAD_DAYS = 14;
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUTPUT_PATH = path.join(ROOT, 'data/archive.json');

function readSupabaseConfig() {
  const src = fs.readFileSync(path.join(ROOT, 'data/config.js'), 'utf8');
  const read = (name) => src.match(new RegExp(`${name}:\\s*["']([^"']+)["']`))?.[1];
  const config = { url: read('url'), apiKey: read('apiKey'), orgId: read('orgId') };
  if (!config.url || !config.apiKey || !config.orgId) {
    throw new Error('Failed to parse SUPABASE_CONFIG from data/config.js');
  }
  return config;
}

/** Monate von FIRST_MONTH bis zum Monat, der in LOOKAHEAD_DAYS Tagen läuft. */
export function getMonths(todayIso) {
  const end = new Date(`${todayIso}T12:00:00Z`);
  end.setUTCDate(end.getUTCDate() + LOOKAHEAD_DAYS);
  const lastMonth = end.toISOString().slice(0, 7);

  const months = [];
  let [year, month] = FIRST_MONTH.split('-').map(Number);
  for (;;) {
    const key = `${year}-${String(month).padStart(2, '0')}`;
    if (key > lastMonth) return months;
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    months.push({ key, start: `${key}-01`, end: `${key}-${lastDay}` });
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
}

/**
 * Prüft, ob der Abruf vollständig war.
 *
 * @param {Array<{ key: string, days: Array<object> }>} results
 * @param {object|null} previous - bisheriger Inhalt von data/archive.json
 * @param {object} next - neu berechnetes Archiv
 * @param {string} todayIso
 */
export function assertComplete(results, previous, next, todayIso) {
  for (const { key, days } of results) {
    // Im laufenden und im nächsten Monat kann noch kein Speiseplan stehen
    if (key >= todayIso.slice(0, 7)) continue;
    if (!days.some((day) => day?.dishes?.length > 0)) throw new Error(`No dishes returned for ${key}`);
  }
  if (!isValidArchive(next)) throw new Error('Archive is empty');

  const countPast = (archive) => archive.days.filter((day) => day < todayIso).length;
  if (previous && countPast(next) < countPast(previous)) {
    throw new Error(`Only ${countPast(next)} past days returned, archive already has ${countPast(previous)}`);
  }
}

async function fetchMonth(config, { key, start, end }) {
  const res = await fetch(`${config.url}/rest/v1/rpc/public_get_week_menu`, {
    method: 'POST',
    headers: {
      apikey: config.apiKey,
      authorization: `Bearer ${config.apiKey}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      p_organization_id: config.orgId,
      p_start_date: start,
      p_end_date: end,
      p_dedup_fields: ['name_de', 'location', 'ort_id']
    })
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${key}`);
  const days = await res.json();
  if (!Array.isArray(days)) throw new Error(`Unexpected response for ${key}`);
  return { key, days };
}

function readPrevious() {
  try {
    const data = JSON.parse(fs.readFileSync(OUTPUT_PATH, 'utf8'));
    return isValidArchive(data) ? data : null;
  } catch {
    return null;
  }
}

async function main() {
  const config = readSupabaseConfig();
  const todayIso = getBerlinTodayDate();

  const results = [];
  for (const month of getMonths(todayIso)) {
    results.push(await fetchMonth(config, month));
  }

  const next = buildArchive(results.flatMap((result) => result.days), CANTEENS);
  const previous = readPrevious();
  assertComplete(results, previous, next, todayIso);

  if (previous) {
    const { generatedAt: _ignored, ...content } = previous;
    if (JSON.stringify(content) === JSON.stringify(next)) {
      console.log('Archive unchanged.');
      return;
    }
  }

  const { v, ...content } = next;
  const json = JSON.stringify({ v, generatedAt: new Date().toISOString(), ...content });
  fs.writeFileSync(OUTPUT_PATH, `${json}\n`);
  console.log(`Saved ${OUTPUT_PATH}: ${Math.round(json.length / 1024)} KB, ${next.days.length} days, ${next.dishes.length} dishes.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error('Archive not updated:', err.message);
    process.exit(1);
  });
}
