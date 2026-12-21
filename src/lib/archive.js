/**
 * Archiv: Wann gab es ein Gericht, wie oft, und wann kommt es wieder?
 *
 * Reine Funktionen. `buildArchive` läuft im Skript scripts/update-archive.mjs und in der App
 * (für die Tage des aktuellen Speiseplans), alles andere nur in der App.
 *
 * Format von data/archive.json:
 * {
 *   v: 1,
 *   generatedAt: ISO-Zeit,
 *   days: ['2026-01-22', …],                 Tage mit Gerichten, aufsteigend
 *   canteens: ['unimensa', …],               Bit i der Maske steht für canteens[i]
 *   dishes: [{
 *     n: Anzeigename, k: Schlüssel (cleanDishNameForFavorite),
 *     c: 'm'|'s'|'d', t: 'v'|'g'|'x',        Art; vegan, vegetarisch, sonstiges
 *     p: [Studierende, Beschäftigte, Gäste],  letzter bekannter Preis oder null
 *     o: [tagIndex, mensaMaske, …]            aufsteigend nach Tag
 *   }],
 *   prices: [{ m: '2026-01', s: [v, g, x], e: […], g: […] }]
 * }
 */
import { findCanteensForDish } from './canteen-match.js';
import { getDishDietType } from './diet.js';
import {
  classifyDish,
  cleanDishNameForFavorite,
  cleanDPName,
  detectIncludedSides,
  getDishPrice,
  stripAllergenCodes,
  SIDE_PRICES_BY_TARIFF
} from './dish.js';

export const ARCHIVE_VERSION = 1;
export const ARCHIVE_PAGE_SIZE = 50;
export const ARCHIVE_DATES_PREVIEW = 10;

const CATEGORY_CODES = { main: 'm', meisterwerk: 'm', side: 's', dessert: 'd' };
const DIET_CODES = { vegan: 'v', vegetarian: 'g' };
const PRICE_TARIFFS = [['s', 'student'], ['e', 'employee'], ['g', 'guest']];
const DAY_MS = 86400000;

/** Sammelbegriffe und Aushänge, die kein bestimmtes Gericht bezeichnen (Schlüssel, klein geschrieben). */
export const ARCHIVE_EXCLUDED_PATTERNS = [
  /tagesrestproduktion/,
  /^extra\s?bei/,
  /^beilagen?$/,
  /^(?:beilagen\s?)?salat$/,
  /(?:salat|beilagen|gemüse)\s?buffet/,
  /^(?:vegan: |vegetarisch: )?dessert(?: vegan| sammelrezeptur)?$/,
  /[!#]/,
  /^(?:bitte|wir haben|nur noch)\s/,
  /\stest$/
];

/**
 * @param {string} key - Ergebnis von cleanDishNameForFavorite
 * @returns {boolean}
 */
export function isExcludedFromArchive(key) {
  return !key || ARCHIVE_EXCLUDED_PATTERNS.some((pattern) => pattern.test(key));
}

function getArchiveName(dish, key) {
  const name = cleanDPName(stripAllergenCodes(dish.name_de || dish.name_en || ''))
    .replace(/\s+\d{1,2}[a-z]?(?:\s*,\s*(?:\d{1,2}[a-z]?|vgn|vgt))+\)?\s*$/i, '')
    .replace(/"{2,}/g, '"')
    .replace(/\s+/g, ' ')
    .trim() || key;
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function getMostFrequent(votes) {
  return Object.entries(votes).sort((a, b) => b[1] - a[1])[0][0];
}

function average(values) {
  if (values.length === 0) return null;
  return Math.round((values.reduce((sum, v) => sum + v, 0) / values.length) * 100) / 100;
}

/**
 * Baut das Archiv aus den Rohdaten der Speiseplan-Schnittstelle.
 *
 * @param {Array<{ date: string, dishes: Array<object> }>} menuDays
 * @param {Record<string, object>} canteensMap - CANTEENS
 * @param {string[]} [canteenKeys] - Reihenfolge der Bits
 * @returns {{ v: number, days: string[], canteens: string[], dishes: Array<object>, prices: Array<object> }}
 */
export function buildArchive(menuDays, canteensMap, canteenKeys = Object.keys(canteensMap)) {
  const byDate = new Map();
  for (const day of Array.isArray(menuDays) ? menuDays : []) {
    if (day?.date && Array.isArray(day.dishes) && day.dishes.length > 0) byDate.set(day.date, day.dishes);
  }
  const days = [...byDate.keys()].sort();

  const dishes = new Map();
  const months = new Map();

  days.forEach((date, dayIndex) => {
    for (const dish of byDate.get(date)) {
      const category = classifyDish(dish);
      const code = CATEGORY_CODES[category];
      const key = cleanDishNameForFavorite(dish);
      if (!code || isExcludedFromArchive(key)) continue;

      let mask = 0;
      for (const canteenKey of findCanteensForDish(dish, canteensMap)) {
        const bit = canteenKeys.indexOf(canteenKey);
        if (bit !== -1) mask |= 1 << bit;
      }
      if (mask === 0) continue;

      const diet = DIET_CODES[getDishDietType(dish)] || 'x';
      let entry = dishes.get(key);
      if (!entry) {
        entry = { n: '', k: key, cats: {}, diets: {}, p: [null, null, null], o: [] };
        dishes.set(key, entry);
      }
      entry.n = getArchiveName(dish, key);
      entry.cats[code] = (entry.cats[code] || 0) + 1;
      entry.diets[diet] = (entry.diets[diet] || 0) + 1;
      PRICE_TARIFFS.forEach(([, tariff], i) => {
        const price = getDishPrice(dish, tariff);
        if (price > 0) entry.p[i] = price;
      });
      if (entry.o[entry.o.length - 2] === dayIndex) {
        entry.o[entry.o.length - 1] |= mask;
      } else {
        entry.o.push(dayIndex, mask);
      }

      if (code === 'm') {
        const monthKey = date.slice(0, 7);
        if (!months.has(monthKey)) {
          months.set(monthKey, { s: { v: [], g: [], x: [] }, e: { v: [], g: [], x: [] }, g: { v: [], g: [], x: [] } });
        }
        const missingSides = Math.max(0, 2 - detectIncludedSides(dish, date));
        for (const [short, tariff] of PRICE_TARIFFS) {
          const price = getDishPrice(dish, tariff);
          if (price > 0) months.get(monthKey)[short][diet].push(price + missingSides * SIDE_PRICES_BY_TARIFF[tariff]);
        }
      }
    }
  });

  const toAverages = (group) => [average(group.v), average(group.g), average(group.x)];

  return {
    v: ARCHIVE_VERSION,
    days,
    canteens: [...canteenKeys],
    dishes: [...dishes.values()]
      .sort((a, b) => (a.k < b.k ? -1 : 1))
      .map(({ n, k, cats, diets, p, o }) => ({ n, k, c: getMostFrequent(cats), t: getMostFrequent(diets), p, o })),
    prices: [...months.entries()].map(([m, g]) => ({ m, s: toAverages(g.s), e: toAverages(g.e), g: toAverages(g.g) }))
  };
}

/**
 * @param {unknown} data
 * @returns {boolean}
 */
export function isValidArchive(data) {
  return Boolean(
    data &&
    data.v === ARCHIVE_VERSION &&
    Array.isArray(data.days) && data.days.length > 0 &&
    Array.isArray(data.canteens) &&
    Array.isArray(data.dishes) &&
    Array.isArray(data.prices)
  );
}

/**
 * Archiv plus aktueller Speiseplan. Für Tage ab heute, die der Speiseplan enthält, gilt der Speiseplan.
 *
 * @param {object} archive
 * @param {Array<object>|null} menuDays - state.menuData
 * @param {Record<string, object>} canteensMap
 * @param {string} todayIso
 * @returns {{ canteens: string[], days: string[], prices: Array<object>, dishes: Array<{ name: string, key: string, category: string, diet: string, prices: Array<number|null>, dates: Array<{ date: string, mask: number }> }> }}
 */
export function createArchiveIndex(archive, menuDays, canteensMap, todayIso) {
  const canteens = [...archive.canteens];
  for (const key of Object.keys(canteensMap)) {
    if (!canteens.includes(key)) canteens.push(key);
  }

  const live = buildArchive((menuDays || []).filter((day) => day?.date >= todayIso), canteensMap, canteens);
  const liveDays = new Set(live.days);
  const dishes = new Map();

  for (const dish of archive.dishes) {
    const dates = [];
    for (let i = 0; i < dish.o.length; i += 2) {
      const date = archive.days[dish.o[i]];
      if (!liveDays.has(date)) dates.push({ date, mask: dish.o[i + 1] });
    }
    dishes.set(dish.k, { name: dish.n, key: dish.k, category: dish.c, diet: dish.t, prices: [...dish.p], dates });
  }

  for (const dish of live.dishes) {
    let entry = dishes.get(dish.k);
    if (!entry) {
      entry = { name: dish.n, key: dish.k, category: dish.c, diet: dish.t, prices: [null, null, null], dates: [] };
      dishes.set(dish.k, entry);
    }
    entry.prices = entry.prices.map((price, i) => dish.p[i] ?? price);
    for (let i = 0; i < dish.o.length; i += 2) {
      entry.dates.push({ date: live.days[dish.o[i]], mask: dish.o[i + 1] });
    }
    entry.dates.sort((a, b) => (a.date < b.date ? -1 : 1));
  }

  return {
    canteens,
    days: [...new Set([...archive.days, ...live.days])].sort(),
    prices: archive.prices,
    dishes: [...dishes.values()].filter((dish) => dish.dates.length > 0)
  };
}

/**
 * Zahlen für den Satz am Anfang. Kommende Tage zählen nicht mit.
 *
 * @returns {{ firstDay: string, days: number, mains: number }}
 */
export function getArchiveSummary(index, todayIso) {
  return {
    firstDay: index.days[0],
    days: index.days.filter((day) => day <= todayIso).length,
    mains: index.dishes.filter((dish) => dish.category === 'm' && dish.dates[0].date <= todayIso).length
  };
}

/** Monate mit Speiseplan bis zum laufenden, neuester zuerst ('2026-12', …). */
export function getArchiveMonths(index, todayIso) {
  return [...new Set(index.days.map((day) => day.slice(0, 7)))].filter((month) => month <= todayIso.slice(0, 7)).reverse();
}

/** Bitmaske für eine Liste von Mensen; ohne Liste alle. */
export function getCanteenMask(index, canteenKeys = null) {
  if (!canteenKeys) return -1;
  return canteenKeys.reduce((mask, key) => {
    const bit = index.canteens.indexOf(key);
    return bit === -1 ? mask : mask | (1 << bit);
  }, 0);
}

/** Schlüssel der Mensen in einer Maske, in der Reihenfolge des Archivs. */
export function getMaskCanteens(index, mask) {
  return index.canteens.filter((_, bit) => mask & (1 << bit));
}

function normalizeSearch(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Zustand eines Gerichts in den gewählten Mensen.
 * - `past`: Termine bis heute im gewählten Zeitraum, neuester zuerst
 * - `last`: letzter Tag vor heute; wenn es das Gericht heute gibt, zeigt `next` auf heute
 * - `next`: nächster Termin ab heute, unabhängig vom Zeitraum
 */
export function getDishTimeline(dish, canteenMask, month, todayIso) {
  const all = dish.dates.filter((d) => d.mask & canteenMask);
  const inMonth = month ? all.filter((d) => d.date.startsWith(month)) : all;
  const past = inMonth.filter((d) => d.date <= todayIso).reverse();
  const upcoming = all.filter((d) => d.date >= todayIso);
  return {
    past,
    upcoming,
    inRange: inMonth.length > 0,
    count: past.length,
    lastServed: past[0]?.date || null,
    last: past.find((d) => d.date < todayIso)?.date || null,
    next: upcoming[0] || null,
    isNew: dish.dates[0].date >= todayIso
  };
}

/**
 * Gefilterte und sortierte Liste ohne Obergrenze.
 *
 * @param {object} index - aus createArchiveIndex
 * @param {{ query?: string, month?: string, canteens?: string[]|null, category?: 'm'|'s'|'d', diet?: 'all'|'vegetarian'|'vegan', favorites?: string[]|null, sort?: 'count'|'recent'|'name' }} filters
 * @param {string} todayIso
 * @returns {Array<{ dish: object, timeline: object }>}
 */
export function queryArchive(index, filters, todayIso) {
  const { query = '', month = '', canteens = null, category = 'm', diet = 'all', favorites = null, sort = 'count' } = filters;
  const mask = getCanteenMask(index, canteens);
  const tokens = normalizeSearch(query).split(/\s+/).filter(Boolean);
  const favoriteKeys = favorites ? new Set(favorites) : null;

  const rows = [];
  for (const dish of index.dishes) {
    if (dish.category !== category) continue;
    if (diet === 'vegan' && dish.diet !== 'v') continue;
    if (diet === 'vegetarian' && dish.diet === 'x') continue;
    if (favoriteKeys && !favoriteKeys.has(dish.key)) continue;
    if (tokens.length > 0) {
      const name = normalizeSearch(dish.name);
      if (!tokens.every((token) => name.includes(token))) continue;
    }
    const timeline = getDishTimeline(dish, mask, month, todayIso);
    if (timeline.inRange) rows.push({ dish, timeline });
  }

  const byName = (a, b) => a.dish.name.localeCompare(b.dish.name, 'de');
  const byCount = (a, b) => b.timeline.count - a.timeline.count;
  const byRecent = (a, b) => (b.timeline.lastServed || '').localeCompare(a.timeline.lastServed || '');
  const order = { count: [byCount, byRecent, byName], recent: [byRecent, byCount, byName], name: [byName] }[sort] || [byName];
  return rows.sort((a, b) => {
    for (const compare of order) {
      const result = compare(a, b);
      if (result !== 0) return result;
    }
    return 0;
  });
}

function toDayNumber(isoDate) {
  return Math.round(Date.parse(`${isoDate}T00:00:00Z`) / DAY_MS);
}

/**
 * Üblicher Abstand in Kalendertagen: Median der Abstände, erst ab vier Terminen.
 *
 * @param {string[]} dates - ISO-Daten, Reihenfolge egal
 * @returns {number|null}
 */
export function getUsualInterval(dates) {
  if (!Array.isArray(dates) || dates.length < 4) return null;
  const numbers = dates.map(toDayNumber).sort((a, b) => a - b);
  const gaps = numbers.slice(1).map((n, i) => n - numbers[i]).sort((a, b) => a - b);
  const middle = Math.floor(gaps.length / 2);
  return gaps.length % 2 ? gaps[middle] : Math.round((gaps[middle - 1] + gaps[middle]) / 2);
}

/**
 * Teilt einen Abstand in Zahl und Einheit für die Texte archiveInterval*.
 * @param {number} days
 * @returns {{ unit: 'day'|'days'|'week'|'weeks', count: number }}
 */
export function describeInterval(days) {
  if (days <= 1) return { unit: 'day', count: 1 };
  if (days < 6) return { unit: 'days', count: days };
  const weeks = Math.max(1, Math.round(days / 7));
  return { unit: weeks === 1 ? 'week' : 'weeks', count: weeks };
}

/**
 * @param {Array<{ date: string }>} entries - neuester zuerst
 * @returns {Array<{ month: string, entries: Array<object> }>}
 */
export function groupByMonth(entries) {
  const groups = [];
  for (const entry of entries) {
    const month = entry.date.slice(0, 7);
    if (groups[groups.length - 1]?.month !== month) groups.push({ month, entries: [] });
    groups[groups.length - 1].entries.push(entry);
  }
  return groups;
}

/** Preis im gewählten Tarif aus [Studierende, Beschäftigte, Gäste]. */
export function getArchivePrice(prices, tariff) {
  const position = { student: 0, employee: 1 }[tariff] ?? 2;
  return prices[position] ?? null;
}

/**
 * Punkte für das Preisdiagramm im gewählten Tarif, bis zum laufenden Monat.
 *
 * @param {Array<object>} prices - index.prices
 * @param {string} tariff
 * @param {string} todayIso
 * @returns {Array<{ month: string, values: [number|null, number|null, number|null] }>}
 */
export function getPriceSeries(prices, tariff, todayIso) {
  const short = { student: 's', employee: 'e' }[tariff] || 'g';
  return prices
    .filter((entry) => entry.m <= todayIso.slice(0, 7))
    .map((entry) => ({ month: entry.m, values: entry[short] }));
}
