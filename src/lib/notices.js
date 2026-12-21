/**
 * Meldungen der Mensen ("Banderole" des KStW): bereinigen und je Mensa und Tag auswählen.
 */

export const NOTICE_MAX_LENGTH = 500;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Vergleichsform eines amtlichen Gruppennamens (ohne Groß/Klein, ß = ss).
 *
 * @param {string} name
 * @returns {string}
 */
export function normalizeGroupName(name) {
  return String(name || '').trim().toLowerCase().replace(/ß/g, 'ss').replace(/\s+/g, ' ');
}

function cleanText(value) {
  if (typeof value !== 'string') return '';
  const text = value.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return text.length > NOTICE_MAX_LENGTH ? `${text.slice(0, NOTICE_MAX_LENGTH - 1).trimEnd()}…` : text;
}

function cleanEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const group = normalizeGroupName(raw.group || raw.screen_group_name || raw.section_key);
  const de = cleanText(raw.de ?? raw.note_de);
  const en = cleanText(raw.en ?? raw.note_en);
  return group && (de || en) ? { group, de, en } : null;
}

/**
 * Bereinigt Rohdaten der beiden RPCs. Versteht auch die eigene, bereits bereinigte Form (Cache).
 *
 * @param {{ rules?: any, notes?: any }} [raw]
 * @returns {{ rules: Array<{group: string, de: string, en: string, from: string, until: string, weekdays: number[]}>, notes: Array<{group: string, de: string, en: string, date: string}> }}
 */
export function sanitizeNotices(raw) {
  const rules = [];
  const notes = [];

  for (const item of Array.isArray(raw?.notes) ? raw.notes : []) {
    const entry = cleanEntry(item);
    const date = item?.date ?? item?.note_date;
    if (entry && ISO_DATE.test(date)) notes.push({ ...entry, date });
  }

  for (const item of Array.isArray(raw?.rules) ? raw.rules : []) {
    const entry = cleanEntry(item);
    if (!entry || item.is_active === false) continue;
    const from = item.from ?? item.valid_from;
    const until = item.until ?? item.valid_until;
    rules.push({
      ...entry,
      from: ISO_DATE.test(from) ? from : '',
      until: ISO_DATE.test(until) ? until : '',
      weekdays: Array.isArray(item.weekdays) ? item.weekdays.filter((d) => d >= 1 && d <= 7) : []
    });
  }

  return { rules, notes };
}

function isoWeekday(isoDate) {
  const day = new Date(`${isoDate}T12:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

/**
 * Meldungstexte einer Mensa für einen Tag. Tagesnotizen haben Vorrang vor Banderole-Regeln.
 * Das Uhrzeitfenster der Regeln gilt nur für die Bildschirme vor Ort und wird ignoriert.
 *
 * @param {{ rules: Array, notes: Array }|null} notices - Ergebnis von sanitizeNotices
 * @param {{ notice_groups?: string[] }|null} canteen
 * @param {string} isoDate
 * @param {'de'|'en'} [lang='de']
 * @returns {string[]} Klartext, vor der Ausgabe mit escapeHtml behandeln
 */
export function getNoticesForCanteen(notices, canteen, isoDate, lang = 'de') {
  const groups = Array.isArray(canteen?.notice_groups) ? canteen.notice_groups : [];
  if (!notices || groups.length === 0 || !ISO_DATE.test(isoDate)) return [];

  const weekday = isoWeekday(isoDate);
  const seen = new Set();
  const result = [];

  groups.forEach((groupName, idx) => {
    const group = normalizeGroupName(groupName);
    let hits = (notices.notes || []).filter((n) => n.group === group && n.date === isoDate);
    if (hits.length === 0) {
      hits = (notices.rules || []).filter(
        (r) =>
          r.group === group &&
          (!r.from || r.from <= isoDate) &&
          (!r.until || isoDate <= r.until) &&
          (r.weekdays.length === 0 || r.weekdays.includes(weekday))
      );
    }
    for (const hit of hits) {
      const text = lang === 'en' ? hit.en || hit.de : hit.de || hit.en;
      if (seen.has(text)) continue;
      seen.add(text);
      result.push(idx > 0 ? `${groupName}: ${text}` : text);
    }
  });

  return result;
}
