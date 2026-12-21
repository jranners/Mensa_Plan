import {
  getDishDisplayName,
  getDishComponentsList,
  getBrandAndSubTag,
  getDishLineKey,
  getDishPrice,
  formatPrice,
  classifyDish,
  isBuffetDish,
  getBuffetPricePer100g,
  calculateBuffetPrice,
  detectIncludedSides,
  parseDishServingTime,
  extractDishCounter,
  cleanDishNameForFavorite
} from '../lib/dish.js';
import { getDishDietType, getDishMeatIcons, getDishExtraLabels } from '../lib/diet.js';
import { getDishAllergens, evaluateDishAllergies, getDietConflictText } from '../lib/allergens.js';
import { isFavoriteV2 } from '../lib/storage.js';
import { formatDateHeader } from '../lib/dates.js';
import { escapeHtml } from '../lib/html.js';
import { getIconHTML } from './icons.js';

// Ausgeschrieben, damit Tailwind die Klassen findet
const LINE_CLASSES = {
  gruen: 'bg-linie-gruen',
  blau: 'bg-linie-blau',
  orange: 'bg-linie-orange',
  grau: 'bg-linie-grau',
  rot: 'bg-linie-rot',
  gelb: 'bg-linie-gelb'
};

// Nur echte Menülinien des KStW werden als Text genannt
const NAMED_LINES = ['HEIMSPIEL', 'WORLDWIDE', 'QUERBEET', 'STREETFOOD', 'SOZIALGERICHT', 'MEISTERWERK'];

/**
 * Überschrift des gewählten Tages, bei Bedarf mit Link zum Abfragen des Standorts.
 *
 * @param {string} isoDate
 * @param {object} state
 * @returns {string}
 */
export function getDateHeaderHTML(isoDate, state) {
  if (!isoDate) return '';
  const t = state.translations[state.lang];
  const hasDistances = Object.keys(state.canteenDistancesKm || {}).length > 0;

  return `
    <div class="relative">
      <h2 class="leading-tight">
        <span class="block text-[14px] font-light">${escapeHtml(t.menuForPrefix)}</span>
        <span class="block text-[20px] font-medium">${escapeHtml(formatDateHeader(isoDate, state.lang))}</span>
      </h2>
      ${
        hasDistances
          ? ''
          : `<button type="button" data-action="request-user-location" class="text-btn absolute -top-3 right-0 underline underline-offset-2">${escapeHtml(t.enableDistanceBtn)}</button>`
      }
    </div>
  `;
}

/**
 * Überschrift eines Abschnitts (Hauptgerichte, Beilagen, …).
 *
 * @param {'main'|'meisterwerk'|'buffet'|'side'|'dessert'} sectionKey
 * @param {object} state
 * @returns {string}
 */
export function renderSectionHeader(sectionKey, state) {
  const t = state.translations[state.lang];
  const labels = {
    main: t.sectionMain,
    meisterwerk: t.sectionMeisterwerk,
    buffet: t.sectionBuffet,
    side: t.sectionSide,
    dessert: t.sectionDessert
  };

  return `<h3 class="col-span-full mt-1 border-b border-line pb-1 text-[15px] font-medium dark:border-nightline">${escapeHtml(labels[sectionKey] || sectionKey)}</h3>`;
}

/**
 * Meta-Zeile eines Gerichts als Fließtext: Ernährung · Tierart · Linie · Theke · Uhrzeit.
 *
 * @param {object} dish
 * @param {string} canteenKey
 * @param {object} state
 * @param {{ isUnavailable: boolean, dietType: string, species: Array<object>, includedSides?: number }} info
 * @returns {string}
 */
function renderMetaLine(dish, canteenKey, state, { isUnavailable, dietType, species, includedSides = 0 }) {
  const t = state.translations[state.lang];
  const parts = [];
  const add = (text, classes = '', title = '') => {
    if (!text) return;
    parts.push(
      `<span${classes ? ` class="${classes}"` : ''}${title ? ` title="${escapeHtml(title)}"` : ''}>${escapeHtml(text)}</span>`
    );
  };

  if (dish.is_available === false) add(t.soldOut, 'font-medium text-error dark:text-error-dark');
  if (dietType === 'vegan') add(t.veganLabel, 'font-medium text-vegan dark:text-vegan-dark');
  if (dietType === 'vegetarian') add(t.vegetarianLabel, 'font-medium text-vegan dark:text-vegan-dark');
  for (const item of [...species, ...getDishExtraLabels(dish)]) {
    add(t[item.key] || item.labelDe, '', t.speciesDisclaimer);
  }

  const brand = getBrandAndSubTag(dish, t);
  const isRepeatedInHeading = brand.brandKey === 'MEISTERWERK' && classifyDish(dish) === 'meisterwerk';
  if (NAMED_LINES.includes(brand.brandKey) && !isRepeatedInHeading) add(brand.brandName);
  add(brand.subTag);

  if (includedSides > 0) add(includedSides === 2 ? t.includedTwoSides : t.includedOneSide);
  add(extractDishCounter(dish, canteenKey));

  const serving = parseDishServingTime(dish);
  if (serving && serving.servingTime) {
    const time = `${serving.servingTime.replace(/\s*-\s*/g, '–')}${t.hoursSuffix}`;
    if (isUnavailable) add(`${time}, ${t.dishTimeEnded}`, 'font-medium text-error dark:text-error-dark');
    else add(time);
  }

  if (parts.length === 0) return '';
  return `<p class="mt-1 text-[13px] leading-snug text-muted dark:text-nightmuted">${parts.join('&nbsp;· ')}</p>`;
}

/**
 * Hinweise zu Allergenen. Sie erscheinen immer sichtbar in der Karte, nie nur im Aufklappbereich.
 *
 * @param {object} dish
 * @param {object} state
 * @returns {string}
 */
function renderAllergyWarnings(dish, state) {
  const t = state.translations[state.lang];
  const result = evaluateDishAllergies(dish, state.allergies);
  const texts = [];

  if (Array.isArray(state.allergies) && state.allergies.length > 0) {
    if (result.hasNoInfo) texts.push(t.missingAllergensWarning);
    if (result.uncertainBy.length > 0) texts.push(t.uncertainDessertBadge);
  }
  if (result.dietConflict && (state.diet === 'vegan' || state.diet === 'vegetarian')) {
    texts.push(getDietConflictText(result.dietConflict, t));
  }

  return texts.map((text) => `<p class="warn-box mt-2">${escapeHtml(text)}</p>`).join('');
}

function renderAllergensButton(dish, dishKey, canteenKey, state) {
  const t = state.translations[state.lang];
  const codes = getDishAllergens(dish);
  if (codes.length === 0) return '<span></span>';
  return `
    <button type="button" data-action="show-allergens" data-dish-id="${escapeHtml(String(dish.id))}" data-dish-key="${escapeHtml(dishKey)}" data-canteen-key="${escapeHtml(canteenKey)}" class="text-btn min-w-0 text-left">
      <span class="truncate"><span class="underline underline-offset-2">${escapeHtml(t.allergensBtn)}</span> ${escapeHtml(codes.join(', '))}</span>
    </button>
  `;
}

function renderFavoriteButton(cleanName, dishKey, canteenKey, state) {
  const t = state.translations[state.lang];
  const isFav = isFavoriteV2(cleanName);
  return `
    <button type="button" data-action="favorite-toggle" data-dish-name="${escapeHtml(cleanName)}" data-dish-key="${escapeHtml(dishKey)}" data-canteen-key="${escapeHtml(canteenKey)}" aria-label="${escapeHtml(isFav ? t.favoriteRemoveAria : t.favoriteAddAria)}" aria-pressed="${isFav ? 'true' : 'false'}" class="icon-btn ${isFav ? 'text-linie-rot dark:text-sun' : 'text-muted dark:text-nightmuted'}">
      ${getIconHTML(isFav ? 'favorite' : 'favorite_border')}
    </button>
  `;
}

function renderPrice(rawPrice, text, unit, state, sizeClass) {
  const t = state.translations[state.lang];
  if (!(rawPrice > 0)) {
    return `<p class="max-w-[96px] shrink-0 text-right text-[13px] leading-snug text-muted dark:text-nightmuted">${escapeHtml(t.priceUnknown)}</p>`;
  }
  return `<p class="shrink-0 whitespace-nowrap text-right font-bold ${sizeClass}">${escapeHtml(text)}${unit ? `<span class="block text-[12px] font-normal text-muted dark:text-nightmuted">${escapeHtml(unit)}</span>` : ''}</p>`;
}

/**
 * Berechnet die Beilagenauswahl eines Hauptgerichts und deren Aufpreis.
 *
 * @returns {{ items: Array<object>, chosen: Array<object>, extraCost: number, total: number }|null}
 */
function getSideCombo(dish, rawPrice, dishKey, availableSides, state) {
  if (!(rawPrice > 0) || !Array.isArray(availableSides)) return null;

  const items = [];
  const seen = new Set();
  for (const side of availableSides) {
    const clean = cleanDishNameForFavorite(side);
    const price = getDishPrice(side, state.tariff) ?? 0;
    if (!clean || price <= 0 || seen.has(clean)) continue;
    seen.add(clean);
    items.push({ clean, price, name: getDishDisplayName(side, state.lang) });
  }
  if (items.length === 0) return null;

  const selectedNames = state.dishSideCombos?.[dishKey] || [];
  const chosen = items.filter((s) => selectedNames.includes(s.clean));
  const extraCost = [...chosen]
    .sort((a, b) => a.price - b.price)
    .slice(detectIncludedSides(dish, state.activeDate))
    .reduce((sum, s) => sum + s.price, 0);

  return { items, chosen, extraCost, total: Math.round((rawPrice + extraCost) * 100) / 100 };
}

function renderSideCombo(combo, dishKey, canteenKey, isOpen, state) {
  const t = state.translations[state.lang];
  const label =
    combo.chosen.length === 0
      ? t.sideComboBtn
      : `${t.sideComboSelected.replace('{count}', String(combo.chosen.length))} (+${formatPrice(combo.extraCost)})`;

  return `
    <button type="button" data-action="toggle-combo-drawer" data-dish-key="${escapeHtml(dishKey)}" data-canteen-key="${escapeHtml(canteenKey)}" aria-expanded="${isOpen ? 'true' : 'false'}" class="text-btn">
      ${getIconHTML('grain', 'text-[18px]')}<span>${escapeHtml(label)}</span>
    </button>
    <div class="flex flex-wrap gap-2 pb-2 ${isOpen ? '' : 'hidden'}">
      ${combo.items
        .map(
          (s) => `
        <button type="button" data-action="toggle-dish-side-combo" data-dish-key="${escapeHtml(dishKey)}" data-canteen-key="${escapeHtml(canteenKey)}" data-side-clean="${escapeHtml(s.clean)}" aria-pressed="${combo.chosen.includes(s) ? 'true' : 'false'}" class="chip max-w-full text-[13px]">
          <span class="truncate">${escapeHtml(s.name)}</span><span class="shrink-0">${formatPrice(s.price)}</span>
        </button>`
        )
        .join('')}
    </div>
  `;
}

function renderBuffetCalculator(buffetRate, state) {
  const t = state.translations[state.lang];
  const defaultGrams = 250;
  return `
    <div class="mt-3 border-t border-line pt-2 dark:border-nightline" data-buffet-calc data-rate="${buffetRate}">
      <p class="flex items-baseline justify-between gap-2 text-[14px]">
        <span>${escapeHtml(t.buffetCalcTitle)}</span>
        <span class="font-bold" data-buffet-result aria-live="polite">${defaultGrams} g ≈ ${formatPrice(calculateBuffetPrice(buffetRate, defaultGrams))}</span>
      </p>
      <div class="mt-2 flex flex-wrap gap-2">
        ${[150, 250, 350, 500]
          .map(
            (g) =>
              `<button type="button" data-action="buffet-preset" data-grams="${g}" aria-pressed="${g === defaultGrams ? 'true' : 'false'}" class="chip">${g} g</button>`
          )
          .join('')}
      </div>
    </div>
  `;
}

/**
 * Karte für Hauptgericht, Meisterwerk oder Buffet.
 *
 * @param {object} dish
 * @param {boolean} isUnavailable - Ausgabezeit ist vorbei
 * @param {object} state
 * @param {string} [canteenKey='']
 * @param {Array<object>} [availableSides=[]]
 * @returns {string}
 */
export function renderMainDishCard(dish, isUnavailable = false, state, canteenKey = '', availableSides = []) {
  const t = state.translations[state.lang];
  const mealName = getDishDisplayName(dish, state.lang);
  const components = getDishComponentsList(dish, mealName, state.lang);
  const cleanName = cleanDishNameForFavorite(dish);
  const dishKey = `${dish.id}::${cleanName}`;
  const moreKey = `${canteenKey}|${dishKey}`;

  const rawPrice = getDishPrice(dish, state.tariff);
  const isBuffet = isBuffetDish(dish);
  const buffetRate = isBuffet ? getBuffetPricePer100g(dish, state.tariff) : null;
  const basePriceText = formatPrice(rawPrice);

  const combo = isBuffet ? null : getSideCombo(dish, rawPrice, dishKey, availableSides, state);
  const hasChosenSides = Boolean(combo && combo.chosen.length > 0);
  const isComboOpen = hasChosenSides || Boolean(state.openComboDrawers?.[dishKey]);
  const priceText = hasChosenSides ? formatPrice(combo.total) : basePriceText;
  let priceUnit = isBuffet ? t.per100g : '';
  if (hasChosenSides) {
    priceUnit = t.comboBasisBadge
      .replace('{price}', basePriceText)
      .replace('{count}', String(combo.chosen.length));
  }

  const dietType = getDishDietType(dish);
  const species = getDishMeatIcons(dish);
  const lineClass = LINE_CLASSES[getDishLineKey(dish, dietType, species.map((s) => s.code))];
  const isSoldOut = dish.is_available === false;
  const isOnTray = Array.isArray(state.tray) && state.tray.some((item) => item.key === dishKey);
  const isMoreOpen = state.openDishMore?.[moreKey] ?? isComboOpen;
  const keyAttrs = `data-dish-key="${escapeHtml(dishKey)}" data-canteen-key="${escapeHtml(canteenKey)}"`;

  const imgUrl = dish.image_thumbnail_url || dish.image_url;
  const imageHTML = imgUrl
    ? `<div class="h-[88px] w-[88px] shrink-0 overflow-hidden rounded bg-paper dark:bg-nightraised"><img src="${escapeHtml(imgUrl)}" alt="" loading="lazy" width="88" height="88" class="h-full w-full object-cover" data-hide-parent-on-error="true"/></div>`
    : '';

  return `
    <article class="card relative flex flex-col overflow-hidden pl-4 pr-3 pt-3">
      <span class="absolute inset-y-0 left-0 w-1 ${lineClass}" aria-hidden="true"></span>
      <div class="flex-1 ${isUnavailable || isSoldOut ? 'text-muted dark:text-nightmuted' : ''}">
        <div class="flex items-start justify-between gap-3">
          <h4 class="min-w-0 break-words text-[17px] font-medium leading-snug">${escapeHtml(mealName)}</h4>
          ${renderPrice(rawPrice, priceText, priceUnit, state, 'text-[17px] leading-snug')}
        </div>
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0 flex-1">
            ${components.length > 0 ? `<p class="mt-1 text-[14px] leading-snug">${components.map((c) => escapeHtml(c)).join(' · ')}</p>` : ''}
            ${renderMetaLine(dish, canteenKey, state, {
              isUnavailable,
              dietType,
              species,
              includedSides: isBuffet ? 0 : detectIncludedSides(dish, state.activeDate)
            })}
          </div>
          ${imageHTML ? `<div class="mt-1">${imageHTML}</div>` : ''}
        </div>
      </div>
      ${renderAllergyWarnings(dish, state)}
      ${isBuffet && buffetRate > 0 ? renderBuffetCalculator(buffetRate, state) : ''}
      <div class="relative mt-2">
        <div class="flex min-h-[44px] items-center justify-between gap-1 pr-[84px]">
          ${renderAllergensButton(dish, dishKey, canteenKey, state)}
          ${renderFavoriteButton(cleanName, dishKey, canteenKey, state)}
        </div>
        <details data-dish-more="${escapeHtml(moreKey)}" class="group"${isMoreOpen ? ' open' : ''}>
          <summary data-action="toggle-dish-more" ${keyAttrs} aria-label="${escapeHtml(`${t.moreBtn}: ${mealName}`)}" class="text-btn absolute right-0 top-0 min-h-[44px] w-[76px] justify-end">
            ${escapeHtml(t.moreBtn)}${getIconHTML('expand_more', 'text-[20px] group-open:rotate-180')}
          </summary>
          <div class="flex flex-col items-start border-t border-line py-1 dark:border-nightline">
            ${combo ? renderSideCombo(combo, dishKey, canteenKey, isComboOpen, state) : ''}
            <button type="button" data-action="tray-toggle" ${keyAttrs} data-meal-name="${escapeHtml(mealName)}" aria-pressed="${isOnTray ? 'true' : 'false'}" class="text-btn">
              ${getIconHTML(isOnTray ? 'check_circle' : 'tray', 'text-[18px]')}<span>${escapeHtml(isOnTray ? t.trayRemoveBtn : t.trayAddBtn)}</span>
            </button>
            <button type="button" data-action="export-calendar" ${keyAttrs} class="text-btn">
              ${getIconHTML('calendar_add', 'text-[18px]')}<span>${escapeHtml(t.calendarBtn)}</span>
            </button>
            <button type="button" data-action="share-dish" ${keyAttrs} data-dish-name="${escapeHtml(mealName)}" data-dish-price="${escapeHtml(rawPrice > 0 ? basePriceText : '')}" class="text-btn">
              ${getIconHTML('share', 'text-[18px]')}<span>${escapeHtml(t.shareBtn)}</span>
            </button>
          </div>
        </details>
      </div>
    </article>
  `;
}

/**
 * Zeile für Beilage oder Dessert innerhalb einer gemeinsamen Karte.
 *
 * @param {object} dish
 * @param {boolean} isUnavailable - Ausgabezeit ist vorbei
 * @param {object} state
 * @param {string} [canteenKey='']
 * @returns {string}
 */
export function renderCompactDishCard(dish, isUnavailable = false, state, canteenKey = '') {
  const t = state.translations[state.lang];
  const mealName = getDishDisplayName(dish, state.lang);
  const components = getDishComponentsList(dish, mealName, state.lang);
  const cleanName = cleanDishNameForFavorite(dish);
  const dishKey = `${dish.id}::${cleanName}`;
  const rawPrice = getDishPrice(dish, state.tariff);
  const isOnTray = Array.isArray(state.tray) && state.tray.some((item) => item.key === dishKey);
  const trayLabel = isOnTray ? t.trayRemoveAria : t.trayAddAria;

  return `
    <article class="flex items-start gap-1 py-2.5 pl-4 pr-1">
      <div class="min-w-0 flex-1">
        <div class="${isUnavailable || dish.is_available === false ? 'text-muted dark:text-nightmuted' : ''}">
          <div class="flex items-start justify-between gap-3 pr-2">
            <h4 class="min-w-0 break-words text-[15px] font-medium leading-snug">${escapeHtml(mealName)}</h4>
            ${renderPrice(rawPrice, formatPrice(rawPrice), '', state, 'text-[15px] leading-snug')}
          </div>
          ${components.length > 0 ? `<p class="mt-0.5 text-[13px] leading-snug">${components.map((c) => escapeHtml(c)).join(' · ')}</p>` : ''}
          ${renderMetaLine(dish, canteenKey, state, { isUnavailable, dietType: getDishDietType(dish), species: getDishMeatIcons(dish) })}
        </div>
        ${renderAllergyWarnings(dish, state)}
        <div class="-mb-2 flex max-w-full">${renderAllergensButton(dish, dishKey, canteenKey, state)}</div>
      </div>
      <div class="flex shrink-0">
        <button type="button" data-action="tray-toggle" data-dish-key="${escapeHtml(dishKey)}" data-canteen-key="${escapeHtml(canteenKey)}" data-meal-name="${escapeHtml(mealName)}" aria-label="${escapeHtml(trayLabel)}" aria-pressed="${isOnTray ? 'true' : 'false'}" class="icon-btn ${isOnTray ? '' : 'text-muted dark:text-nightmuted'}">
          ${getIconHTML(isOnTray ? 'check_circle' : 'tray')}
        </button>
        ${renderFavoriteButton(cleanName, dishKey, canteenKey, state)}
      </div>
    </article>
  `;
}
