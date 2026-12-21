import { CANTEENS } from '../../data/canteens.js';
import {
  classifyDish,
  getDishPrice,
  formatPrice,
  detectIncludedSides,
  parseDishServingTime,
  extractDishCounter,
  getDishDisplayName,
  getDishComponentsList,
  cleanDishNameForFavorite
} from '../lib/dish.js';
import { getDishDietType, dishContainsExcludedMeat } from '../lib/diet.js';
import { getDishAllergens, shouldExcludeDish } from '../lib/allergens.js';
import { getCanteenKeyFromDish } from '../lib/canteen-match.js';
import { formatDateHeader } from '../lib/dates.js';
import { escapeHtml } from '../lib/html.js';
import { getIconHTML } from './icons.js';
import { showToast, copyTextToClipboard } from './toast.js';

/**
 * Pure calculation for "Mein Tablett" (Baukasten-Kombinator):
 * Computes total price for active tariff, automatically discounts included side dishes
 * when a main dish includes free sides (e.g. pre-Sept 2026 or explicit "inkl. Beilage"),
 * and aggregates the union of all allergen codes across the tray.
 *
 * @param {Array<{ key: string, dish: object, canteenKey: string, mealName: string }>} trayItems
 * @param {string} [tariff='student']
 * @param {string} [activeDate='']
 * @returns {{
 *   items: Array<{ key: string, dish: object, canteenKey: string, mealName: string, rawPrice: number, effectivePrice: number, isDiscountedSide: boolean, category: string }>,
 *   totalPrice: number,
 *   rawTotal: number,
 *   freeSidesAvailable: number,
 *   freeSidesUsed: number,
 *   unionAllergens: string[]
 * }}
 */
export function computeTraySummary(trayItems = [], tariff = 'student', activeDate = '') {
  if (!Array.isArray(trayItems) || trayItems.length === 0) {
    return {
      items: [],
      totalPrice: 0,
      rawTotal: 0,
      freeSidesAvailable: 0,
      freeSidesUsed: 0,
      unionAllergens: []
    };
  }

  let freeSidesAvailable = 0;
  const allergenSet = new Set();

  const annotated = trayItems.map((entry) => {
    const dish = entry.dish || {};
    const category = classifyDish(dish);
    const rawPrice = getDishPrice(dish, tariff) ?? 0;

    if (category === 'main' || category === 'meisterwerk') {
      const incCount = detectIncludedSides(dish, activeDate);
      if (incCount > 0) {
        freeSidesAvailable += incCount;
      }
    }

    const codes = getDishAllergens(dish);
    for (const code of codes) {
      allergenSet.add(code);
    }

    return {
      ...entry,
      category,
      rawPrice,
      effectivePrice: rawPrice,
      isDiscountedSide: false
    };
  });

  // Discount up to `freeSidesAvailable` side dishes (highest-priced sides first)
  let freeSidesUsed = 0;
  if (freeSidesAvailable > 0) {
    const sideIndices = annotated
      .map((item, idx) => ({ idx, category: item.category, rawPrice: item.rawPrice }))
      .filter((x) => x.category === 'side')
      .sort((a, b) => b.rawPrice - a.rawPrice);

    for (const s of sideIndices) {
      if (freeSidesUsed < freeSidesAvailable) {
        annotated[s.idx].effectivePrice = 0;
        annotated[s.idx].isDiscountedSide = true;
        freeSidesUsed++;
      }
    }
  }

  const rawTotal = annotated.reduce((acc, item) => acc + item.rawPrice, 0);
  const totalPrice = annotated.reduce((acc, item) => acc + item.effectivePrice, 0);
  const unionAllergens = Array.from(allergenSet).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
  );

  return {
    items: annotated,
    totalPrice: Math.round(totalPrice * 100) / 100,
    rawTotal: Math.round(rawTotal * 100) / 100,
    freeSidesAvailable,
    freeSidesUsed,
    unionAllergens
  };
}

/**
 * Toggles a dish on the user's tray (`state.tray`) and re-renders the floating tray bar.
 *
 * @param {object} state
 * @param {string} dishKey
 * @param {object} dish
 * @param {string} canteenKey
 * @param {string} mealName
 */
export function toggleTrayDish(state, dishKey, dish, canteenKey, mealName) {
  if (!Array.isArray(state.tray)) state.tray = [];
  const existingIdx = state.tray.findIndex((item) => item.key === dishKey);
  if (existingIdx >= 0) {
    state.tray.splice(existingIdx, 1);
  } else {
    state.tray.push({
      key: dishKey,
      dish,
      canteenKey,
      mealName: mealName || getDishDisplayName(dish, state.lang)
    });
  }
  renderTrayBar(state);
}

/**
 * Clears all items from `state.tray` and hides the tray bar.
 *
 * @param {object} state
 */
export function clearTray(state) {
  state.tray = [];
  state.trayExpanded = false;
  renderTrayBar(state);
}

/**
 * Renders the floating "Mein Tablett" combinator bar at the bottom of the viewport.
 *
 * @param {object} state
 */
export function renderTrayBar(state) {
  if (typeof document === 'undefined') return;
  const container = document.getElementById('tray-bar-container');
  if (!container) return;

  const trayItems = Array.isArray(state.tray) ? state.tray : [];
  if (trayItems.length === 0) {
    container.innerHTML = '';
    return;
  }

  const t = state.translations[state.lang];
  const summary = computeTraySummary(trayItems, state.tariff, state.activeDate);
  const isExpanded = Boolean(state.trayExpanded);

  const itemsListHTML = summary.items
    .map(
      (item) => `
        <li class="flex items-center justify-between gap-2">
          <span class="min-w-0 flex-1 break-words text-[14px] leading-snug">${escapeHtml(item.mealName)}</span>
          <span class="shrink-0 text-[14px] ${item.isDiscountedSide ? 'text-vegan dark:text-vegan-dark' : 'font-bold'}">${escapeHtml(item.isDiscountedSide ? t.trayIncludedSide : formatPrice(item.effectivePrice))}</span>
          <button type="button" data-action="tray-remove-item" data-dish-key="${escapeHtml(item.key)}" aria-label="${escapeHtml(t.trayRemoveAria)}: ${escapeHtml(item.mealName)}" class="icon-btn">${getIconHTML('close')}</button>
        </li>`
    )
    .join('');

  const detailsHTML = isExpanded
    ? `
      <div id="tray-details" class="max-h-[50vh] overflow-y-auto border-b border-line py-2 pl-4 pr-2 dark:border-nightline">
        <ul class="divide-y divide-line dark:divide-nightline">${itemsListHTML}</ul>
        ${
          summary.unionAllergens.length > 0
            ? `<p class="mt-2 text-[13px] leading-snug text-muted dark:text-nightmuted">${escapeHtml(t.allergensLabel)} ${escapeHtml(summary.unionAllergens.join(', '))}</p>`
            : ''
        }
        <div class="mt-2 flex flex-wrap gap-2">
          <button type="button" data-action="tray-share" class="btn btn-secondary">${getIconHTML('share', 'text-[18px]')}${escapeHtml(t.trayShareBtn)}</button>
          <button type="button" data-action="tray-clear" class="btn btn-secondary">${escapeHtml(t.trayClearBtn)}</button>
        </div>
      </div>`
    : '';

  // Der Abstandhalter hält das Seitenende über dem festen Balken sichtbar
  container.innerHTML = `
    <div class="h-24" aria-hidden="true"></div>
    <aside id="tray-bar" aria-label="${escapeHtml(t.trayTitle)}" class="fixed inset-x-3 bottom-3 z-40 mx-auto max-w-lg overflow-hidden rounded-lg border border-anthracite bg-card dark:border-nightline dark:bg-nightraised">
      ${detailsHTML}
      <button type="button" data-action="tray-expand-toggle" aria-expanded="${isExpanded ? 'true' : 'false'}" class="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 py-2 text-left">
        <span class="min-w-0 flex-1">
          <span class="block text-[15px] font-medium leading-snug">${escapeHtml(t.trayTitle)} (${summary.items.length})</span>
          <span class="block truncate text-[13px] text-muted dark:text-nightmuted">${escapeHtml(summary.items.map((i) => i.mealName).join(' + '))}</span>
        </span>
        <span class="shrink-0 text-[17px] font-bold">${formatPrice(summary.totalPrice)}</span>
        <span class="flex shrink-0 text-[20px]">${getIconHTML(isExpanded ? 'expand_more' : 'expand_less')}</span>
      </button>
    </aside>
  `;
}

/**
 * Shares or copies the user's current tray summary.
 *
 * @param {object} state
 */
export async function shareTraySummary(state) {
  const trayItems = Array.isArray(state.tray) ? state.tray : [];
  if (trayItems.length === 0) return;
  const t = state.translations[state.lang];
  const summary = computeTraySummary(trayItems, state.tariff, state.activeDate);
  const lines = summary.items.map((item) => {
    const p = item.isDiscountedSide ? t.trayIncludedSide : formatPrice(item.effectivePrice);
    return `- ${item.mealName} (${p})`;
  });
  const dateLabel = formatDateHeader(state.activeDate, state.lang);
  const text = `${t.trayTitle}, ${dateLabel}:\n${lines.join('\n')}\n= ${formatPrice(summary.totalPrice)}`;

  if (navigator.share) {
    try {
      await navigator.share({ title: t.trayTitle, text });
      return;
    } catch (err) {
      if (err.name === 'AbortError') return;
    }
  }
  await copyTextToClipboard(text, state);
}

/**
 * Formats and shares a canteen's daily menu plan ("Mensa-Treff" Day-Plan Share).
 *
 * @param {object} state
 * @param {string} canteenKey
 */
export async function shareCanteenDayPlan(state, canteenKey) {
  const canteen = CANTEENS[canteenKey];
  if (!canteen || !Array.isArray(state.menuData)) return;

  const dayData = state.menuData.find((d) => d.date === state.activeDate);
  if (!dayData || !Array.isArray(dayData.dishes)) return;

  const matchingDishes = dayData.dishes.filter((dish) => {
    if (!getCanteenKeyFromDish(dish, canteenKey, canteen)) return false;
    const cat = classifyDish(dish);
    if (cat !== 'main' && cat !== 'meisterwerk') return false;
    if (state.diet !== 'all') {
      const dType = getDishDietType(dish);
      if (state.diet === 'vegan' && dType !== 'vegan') return false;
      if (state.diet === 'vegetarian' && dType !== 'vegan' && dType !== 'vegetarian') return false;
    }
    if (shouldExcludeDish(dish, state.allergies)) return false;
    return !dishContainsExcludedMeat(dish, state.excludedMeats);
  });

  if (matchingDishes.length === 0) return;

  const t = state.translations[state.lang];
  const seenNames = new Set();
  const bulletLines = [];
  for (const dish of matchingDishes) {
    const cleanName = cleanDishNameForFavorite(dish);
    if (seenNames.has(cleanName)) continue;
    seenNames.add(cleanName);

    const name = getDishDisplayName(dish, state.lang);
    const dType = getDishDietType(dish);
    const price = getDishPrice(dish, state.tariff);
    const details = [
      dType === 'vegan' ? t.veganLabel : dType === 'vegetarian' ? t.vegetarianLabel : '',
      price > 0 ? formatPrice(price) : ''
    ].filter(Boolean);
    bulletLines.push(`- ${name}${details.length > 0 ? ` (${details.join(', ')})` : ''}`);
  }

  const dateLabel = formatDateHeader(state.activeDate, state.lang);
  const url = new URL(window.location.origin + window.location.pathname);
  url.searchParams.set('canteen', canteenKey);
  url.searchParams.set('date', state.activeDate);

  const shareText = `${canteen.name}, ${dateLabel}:\n${bulletLines.join('\n')}\n${url.toString()}`;

  if (navigator.share) {
    try {
      await navigator.share({ title: `${canteen.name}, ${dateLabel}`, text: shareText });
      return;
    } catch (err) {
      if (err.name === 'AbortError') return;
    }
  }
  await copyTextToClipboard(shareText, state);
}

/**
 * Pure helper generating RFC 5545 `.ics` calendar file content for a dish on a given ISO date.
 *
 * @param {object} dish
 * @param {string} isoDate
 * @param {string} canteenKey
 * @param {object} state
 * @returns {string}
 */
export function generateDishIcsContent(dish, isoDate, canteenKey, state) {
  const lang = state?.lang || 'de';
  const tariff = state?.tariff || 'student';
  const canteen = CANTEENS[canteenKey] || { name: canteenKey || 'KStW Mensa' };
  const mealName = getDishDisplayName(dish, lang);
  const components = getDishComponentsList(dish, mealName, lang);
  const counter = extractDishCounter(dish, canteenKey);
  const price = getDishPrice(dish, tariff);
  const priceStr = price != null ? formatPrice(price) : '';

  const servingTime = parseDishServingTime(dish);
  const startHour = servingTime ? Math.floor(servingTime.startHour) : 12;
  const startMin = servingTime ? Math.round((servingTime.startHour % 1) * 60) : 0;
  // Eine Stunde, höchstens bis zum Ende der Ausgabe
  const end = servingTime ? Math.min(servingTime.endHour, servingTime.startHour + 1) : 13;
  const endHour = Math.floor(end);
  const endMin = Math.round((end % 1) * 60);

  const dateCompact = String(isoDate || '').replace(/-/g, '');
  const pad2 = (n) => String(n).padStart(2, '0');
  const dtStart = `${dateCompact}T${pad2(startHour)}${pad2(startMin)}00`;
  const dtEnd = `${dateCompact}T${pad2(endHour)}${pad2(endMin)}00`;
  const dtStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

  const locationParts = [canteen.name];
  if (counter) locationParts.push(counter);
  const location = locationParts.join(' – ');

  const descParts = [];
  if (components.length > 0) descParts.push(components.join(', '));
  if (priceStr) descParts.push(`${lang === 'en' ? 'Price' : 'Preis'}: ${priceStr}`);
  const description = descParts.join(' | ');

  const escapeIcs = (str) => String(str || '').replace(/([,;\\])/g, '\\$1').replace(/\r?\n/g, '\\n');

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//KStW Mensaplan PWA//DE',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:kstw-${dateCompact}-${dish.id || 'dish'}@mensaplan.local`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART;TZID=Europe/Berlin:${dtStart}`,
    `DTEND;TZID=Europe/Berlin:${dtEnd}`,
    `SUMMARY:${escapeIcs(`🍽️ ${mealName} (${canteen.name})`)}`,
    `LOCATION:${escapeIcs(location)}`,
    `DESCRIPTION:${escapeIcs(description)}`,
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n');
}

/**
 * Triggers a client-side `.ics` download for a dish so users can add a Mensa lunch reminder.
 *
 * @param {object} dish
 * @param {string} isoDate
 * @param {string} canteenKey
 * @param {object} state
 */
export function exportDishToCalendar(dish, isoDate, canteenKey, state) {
  if (typeof document === 'undefined') return;
  const icsContent = generateDishIcsContent(dish, isoDate, canteenKey, state);
  const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `mensa-${isoDate || 'termin'}.ics`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  const t = state.translations[state.lang];
  showToast(t.exportCalendarAria, 'calendar_add', { closeLabel: t.closeBtn });
}
