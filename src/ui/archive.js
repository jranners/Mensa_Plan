/**
 * Archiv (#archive-view): vollständige Gerichteliste mit Terminen und ein Preisdiagramm.
 * Wird erst beim Öffnen geladen (dynamischer Import in app.js).
 */
import { CANTEENS } from '../../data/canteens.js';
import {
  ARCHIVE_DATES_PREVIEW,
  ARCHIVE_PAGE_SIZE,
  createArchiveIndex,
  describeInterval,
  getArchiveMonths,
  getArchivePrice,
  getArchiveSummary,
  getCanteenMask,
  getDishTimeline,
  getMaskCanteens,
  getPriceSeries,
  getUsualInterval,
  groupByMonth,
  isValidArchive,
  queryArchive
} from '../lib/archive.js';
import { getAllowedMenuDates, parseIsoParts } from '../lib/dates.js';
import { formatPrice } from '../lib/dish.js';
import { trapFocus } from '../lib/a11y.js';
import { escapeHtml } from '../lib/html.js';
import { logger } from '../lib/logger.js';
import { getIconHTML } from './icons.js';
import { syncAppInertState } from './modals.js';

// Linienfarben: hell und dunkel getrennt gewählt, auch bei Farbfehlsichtigkeit unterscheidbar
const PRICE_LINES = [
  { labelKey: 'archiveLineVegan', stroke: 'stroke-[#246B08] dark:stroke-[#37831B]', fill: 'fill-[#246B08] dark:fill-[#37831B]' },
  { labelKey: 'archiveLineVegetarian', stroke: 'stroke-[#CB8300] dark:stroke-[#CC9018]', fill: 'fill-[#CB8300] dark:fill-[#CC9018]' },
  { labelKey: 'archiveLineMeat', stroke: 'stroke-[#0A7DB8] dark:stroke-[#4F8FE8]', fill: 'fill-[#0A7DB8] dark:fill-[#4F8FE8]' }
];

const CHART_HEIGHT = 220;
const CHART_TOP = 12;
const CHART_BOTTOM = 26;
const CHART_LEFT = 46;
const CHART_RIGHT = 88;

let archive = null; // Inhalt von data/archive.json
let index = null; // Archiv plus aktueller Speiseplan
let view = null; // Filter und aufgeklappte Zeilen, bei jedem Öffnen neu
let chart = null; // Maße des gezeichneten Diagramms
let listenersReady = false;

function getT(state) {
  return state.translations[state.lang] || state.translations.de;
}

function formatDate(isoDate, state, options) {
  const parts = parseIsoParts(isoDate.length === 7 ? `${isoDate}-01` : isoDate);
  const date = new Date(parts.year, parts.month - 1, parts.day, 12);
  return date.toLocaleDateString(state.lang === 'de' ? 'de-DE' : 'en-GB', options).replace(/^(\p{L}{2})\./u, '$1');
}

const formatLongDate = (isoDate, state) => formatDate(isoDate, state, { weekday: 'short', day: 'numeric', month: 'long' });
const formatMonth = (month, state) => formatDate(month, state, { month: 'long', year: 'numeric' });

/** "15. Dezember"; Jahr nur, wenn es nicht das laufende ist. */
function formatPastDate(isoDate, state) {
  const sameYear = isoDate.slice(0, 4) === state.todayIso.slice(0, 4);
  return formatDate(isoDate, state, { day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }) });
}

function formatCanteens(mask) {
  return getMaskCanteens(index, mask).map((key) => CANTEENS[key]?.name || key).join(', ');
}

function getSelectedCanteens(state) {
  if (view.canteen === 'all') return null;
  if (view.canteen === 'mine') return state.selectedCanteens;
  return [view.canteen];
}

// --- Öffnen, Schließen, Laden ---

export function showArchive(state, modalState) {
  const modal = document.getElementById('archive-view');
  if (!modal) return;
  view = {
    tab: 'dishes',
    query: '',
    month: '',
    canteen: 'all',
    category: 'm',
    diet: state.diet,
    sort: 'count',
    favoritesOnly: false,
    limit: ARCHIVE_PAGE_SIZE,
    open: new Set(),
    allDates: new Set()
  };
  index = archive ? createArchiveIndex(archive, state.menuData, CANTEENS, state.todayIso) : null;

  setupListeners(modal, state);
  modal.classList.remove('hidden');
  syncAppInertState();
  modalState.cleanupArchiveTrap?.();
  modalState.cleanupArchiveTrap = trapFocus(modal);

  renderTabs(state);
  if (index) renderBody(state);
  else loadArchive(state);
}

export function hideArchive(modalState) {
  const modal = document.getElementById('archive-view');
  if (!modal) return;
  modal.classList.add('hidden');
  modalState.cleanupArchiveTrap?.();
  modalState.cleanupArchiveTrap = null;
  syncAppInertState();
  document.getElementById('menu-btn')?.focus();
}

async function loadArchive(state) {
  const body = document.getElementById('archive-body');
  const t = getT(state);
  body.innerHTML = `<p role="status" class="py-8 text-center text-[15px] text-muted dark:text-nightmuted">${escapeHtml(t.archiveLoading)}</p>`;
  try {
    const res = await fetch('data/archive.json');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!isValidArchive(data)) throw new Error('Unexpected archive format');
    archive = data;
    index = createArchiveIndex(archive, state.menuData, CANTEENS, state.todayIso);
    renderBody(state);
  } catch (err) {
    logger.warn('Could not load archive:', err);
    body.innerHTML = `
      <div role="alert" class="py-8 text-center">
        <p class="mb-4 text-[15px]">${escapeHtml(t.archiveLoadError)}</p>
        <button type="button" data-action="archive-retry" class="btn btn-secondary">${escapeHtml(t.retryBtn)}</button>
      </div>
    `;
  }
}

/** Nach dem Merken oder Entfernen eines Favoriten; ohne geöffnetes Archiv ohne Wirkung. */
export function refreshArchiveFavorites(state, dishKey) {
  if (!index || !document.getElementById('archive-list')) return;
  if (view.favoritesOnly) renderList(state);
  else renderRow(state, dishKey, 'favorite-toggle');
}

// --- Bedienung ---

function setupListeners(modal, state) {
  if (listenersReady) return;
  listenersReady = true;

  modal.addEventListener('click', (e) => {
    const btn = e.target.closest?.('[data-action^="archive-"]');
    if (!btn) return;
    const key = btn.getAttribute('data-dish');
    switch (btn.getAttribute('data-action')) {
      case 'archive-retry':
        loadArchive(state);
        break;
      case 'archive-tab':
        view.tab = btn.getAttribute('data-tab');
        renderTabs(state);
        if (index) renderBody(state);
        break;
      case 'archive-favorites':
        view.favoritesOnly = !view.favoritesOnly;
        btn.setAttribute('aria-pressed', String(view.favoritesOnly));
        resetList(state);
        break;
      case 'archive-toggle':
        if (!view.open.delete(key)) view.open.add(key);
        renderRow(state, key, 'archive-toggle');
        break;
      case 'archive-all-dates':
        view.allDates.add(key);
        renderRow(state, key, 'archive-toggle');
        break;
      case 'archive-more': {
        const firstNew = view.limit;
        view.limit += ARCHIVE_PAGE_SIZE;
        renderList(state);
        document.querySelectorAll('#archive-list [data-action="archive-toggle"]')[firstNew]?.focus({ preventScroll: true });
        break;
      }
    }
  });

  modal.addEventListener('input', (e) => {
    if (e.target.id !== 'archive-search') return;
    view.query = e.target.value;
    resetList(state);
  });

  modal.addEventListener('change', (e) => {
    const field = e.target.getAttribute('data-archive-filter');
    if (!field) return;
    view[field] = e.target.value;
    resetList(state);
  });

  const inspect = (e) => {
    const svg = e.target.closest?.('#archive-chart');
    if (!svg || !chart) return;
    const box = svg.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * chart.width;
    const position = Math.round((x - CHART_LEFT) / chart.step);
    renderChartReadout(state, Math.max(0, Math.min(chart.series.length - 1, position)), true);
  };
  modal.addEventListener('pointermove', inspect);
  modal.addEventListener('pointerdown', inspect);
}

function resetList(state) {
  view.limit = ARCHIVE_PAGE_SIZE;
  renderList(state);
}

// --- Darstellung ---

function renderTabs(state) {
  const t = getT(state);
  document.getElementById('archive-tabs').innerHTML = [['dishes', t.archiveTabDishes], ['prices', t.archiveTabPrices]]
    .map(([tab, label]) => `
      <button type="button" data-action="archive-tab" data-tab="${tab}" aria-pressed="${view.tab === tab}" class="tab-btn">${escapeHtml(label)}</button>
    `)
    .join('');
  document.querySelector(`#archive-tabs [data-tab="${view.tab}"]`)?.focus({ preventScroll: true });
}

function renderBody(state) {
  const body = document.getElementById('archive-body');
  body.scrollTop = 0;
  if (view.tab === 'prices') {
    renderPrices(state, body);
    return;
  }
  const t = getT(state);
  const summary = getArchiveSummary(index, state.todayIso);
  body.innerHTML = `
    <p class="text-[15px] leading-snug">${escapeHtml(
      t.archiveSummary
        .replace('{date}', formatDate(summary.firstDay, state, { day: 'numeric', month: 'long', year: 'numeric' }))
        .replace('{days}', summary.days)
        .replace('{mains}', summary.mains)
    )}</p>
    <input id="archive-search" type="search" enterkeyhint="search" autocomplete="off" placeholder="${escapeHtml(t.archiveSearch)}" aria-label="${escapeHtml(t.archiveSearch)}" class="text-field mt-3">
    <div class="mt-2 grid grid-cols-2 gap-2 md:grid-cols-3">
      ${renderSelect('month', t.archiveMonthAria, [['', t.archiveAllMonths], ...getArchiveMonths(index, state.todayIso).map((m) => [m, formatMonth(m, state)])])}
      ${renderSelect('canteen', t.archiveCanteenAria, [
        ['all', t.archiveAllCanteens],
        ['mine', t.archiveMyCanteens],
        ...Object.entries(CANTEENS).map(([key, canteen]) => [key, canteen.name])
      ])}
      ${renderSelect('category', t.archiveCategoryAria, [['m', t.archiveMains], ['s', t.archiveSides], ['d', t.archiveDesserts]])}
      ${renderSelect('diet', t.archiveDietAria, [['all', t.archiveAllDiets], ['vegetarian', t.vegetarian], ['vegan', t.vegan]])}
      ${renderSelect('sort', t.archiveSortAria, [['count', t.archiveSortCount], ['recent', t.archiveSortRecent], ['name', t.archiveSortName]])}
      <button type="button" data-action="archive-favorites" aria-pressed="${view.favoritesOnly}" class="chip rounded-lg">${escapeHtml(t.archiveFavoritesOnly)}</button>
    </div>
    <p id="archive-count" role="status" class="mt-4 border-b border-line pb-2 text-[14px] text-muted dark:border-nightline dark:text-nightmuted"></p>
    <ul id="archive-list"></ul>
    <div id="archive-more" class="py-4 text-center"></div>
  `;
  renderList(state);
}

function renderSelect(field, label, options) {
  const items = options
    .map(([value, text]) => `<option value="${escapeHtml(value)}"${view[field] === value ? ' selected' : ''}>${escapeHtml(text)}</option>`)
    .join('');
  return `<select data-archive-filter="${field}" aria-label="${escapeHtml(label)}" class="select-field">${items}</select>`;
}

function renderList(state) {
  const t = getT(state);
  const rows = queryArchive(index, {
    query: view.query,
    month: view.month,
    canteens: getSelectedCanteens(state),
    category: view.category,
    diet: view.diet,
    favorites: view.favoritesOnly ? state.favorites : null,
    sort: view.sort
  }, state.todayIso);

  document.getElementById('archive-count').textContent =
    rows.length === 0 ? t.archiveNoMatches : rows.length === 1 ? t.archiveCountOne : t.archiveCount.replace('{count}', rows.length);
  document.getElementById('archive-list').innerHTML = rows
    .slice(0, view.limit)
    .map(({ dish, timeline }) => getRowHTML(dish, timeline, state))
    .join('');
  const rest = rows.length - view.limit;
  document.getElementById('archive-more').innerHTML =
    rest > 0
      ? `<button type="button" data-action="archive-more" class="btn btn-secondary">${escapeHtml(t.archiveMore.replace('{count}', Math.min(rest, ARCHIVE_PAGE_SIZE)))}</button>`
      : '';
}

function renderRow(state, key, focusAction) {
  const row = document.querySelector(`#archive-list [data-archive-row="${CSS.escape(key)}"]`);
  const dish = index.dishes.find((d) => d.key === key);
  if (!row || !dish) return;
  const timeline = getDishTimeline(dish, getCanteenMask(index, getSelectedCanteens(state)), view.month, state.todayIso);
  row.outerHTML = getRowHTML(dish, timeline, state);
  document
    .querySelector(`#archive-list [data-archive-row="${CSS.escape(key)}"] [data-action="${focusAction}"]`)
    ?.focus({ preventScroll: true });
}

function getNextText(timeline, state) {
  const t = getT(state);
  if (!timeline.next) return '';
  if (timeline.next.date === state.todayIso) return t.archiveToday;
  return (timeline.isNew ? t.archiveFirstOn : t.archiveAgainOn).replace('{date}', formatLongDate(timeline.next.date, state));
}

function getRowHTML(dish, timeline, state) {
  const t = getT(state);
  const isOpen = view.open.has(dish.key);
  const isFavorite = state.favorites.includes(dish.key);
  const facts = [
    timeline.count > 0 ? (timeline.count === 1 ? t.archiveTimesOne : t.archiveTimes.replace('{count}', timeline.count)) : '',
    timeline.last ? t.archiveLast.replace('{date}', formatPastDate(timeline.last, state)) : ''
  ].filter(Boolean);
  const next = getNextText(timeline, state);

  return `
    <li data-archive-row="${escapeHtml(dish.key)}" class="border-b border-line dark:border-nightline">
      <div class="flex items-start gap-1">
        <button type="button" data-action="archive-toggle" data-dish="${escapeHtml(dish.key)}" aria-expanded="${isOpen}" class="flex min-h-[56px] min-w-0 flex-1 items-start gap-2 py-3 text-left">
          <span class="min-w-0 flex-1">
            <span class="block break-words text-[16px] font-medium leading-snug">${escapeHtml(dish.name)}</span>
            ${facts.length > 0 ? `<span class="mt-0.5 block text-[13px] leading-snug text-muted dark:text-nightmuted">${escapeHtml(facts.join(' · '))}</span>` : ''}
            ${next ? `<span class="mt-1 inline-block rounded bg-sun px-1.5 py-0.5 text-[13px] font-medium leading-snug text-ink">${escapeHtml(next)}</span>` : ''}
          </span>
          <span class="mt-0.5 shrink-0 text-[20px] text-muted dark:text-nightmuted">${getIconHTML(isOpen ? 'expand_less' : 'expand_more')}</span>
        </button>
        <button type="button" data-action="favorite-toggle" data-dish-name="${escapeHtml(dish.key)}" aria-label="${escapeHtml(isFavorite ? t.favoriteRemoveAria : t.favoriteAddAria)}: ${escapeHtml(dish.name)}" aria-pressed="${isFavorite}" class="icon-btn mt-1.5 ${isFavorite ? 'text-linie-rot dark:text-sun' : 'text-muted dark:text-nightmuted'}">
          ${getIconHTML(isFavorite ? 'favorite' : 'favorite_border')}
        </button>
      </div>
      ${isOpen ? getDetailsHTML(dish, timeline, state) : ''}
    </li>
  `;
}

function getDetailsHTML(dish, timeline, state) {
  const t = getT(state);
  const mask = getCanteenMask(index, getSelectedCanteens(state));
  const facts = [];

  if (timeline.next) {
    facts.push([
      t.archiveNextLabel,
      `${escapeHtml(formatLongDate(timeline.next.date, state))}: ${escapeHtml(formatCanteens(timeline.next.mask & mask))}${getJumpButtonHTML(timeline.next, mask, state)}`
    ]);
  }
  const interval = getUsualInterval(dish.dates.filter((d) => d.mask & mask).map((d) => d.date));
  if (interval) {
    const { unit, count } = describeInterval(interval);
    const text = { day: t.archiveIntervalDay, days: t.archiveIntervalDays, week: t.archiveIntervalWeek, weeks: t.archiveIntervalWeeks }[unit];
    facts.push([t.archiveIntervalLabel, escapeHtml(text.replace('{count}', count))]);
  }
  const price = getArchivePrice(dish.prices, state.tariff);
  if (price) facts.push([t.archivePriceLabel, `${formatPrice(price)} (${escapeHtml(getTariffName(state))})`]);

  return `
    <div class="pb-4 pr-2 text-[14px] leading-snug">
      ${facts.length > 0 ? `<dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">${facts.map(([label, value]) => `<dt class="text-muted dark:text-nightmuted">${escapeHtml(label)}</dt><dd>${value}</dd>`).join('')}</dl>` : ''}
      ${getDatesHTML(dish, timeline, mask, state)}
    </div>
  `;
}

function getTariffName(state) {
  const t = getT(state);
  return { student: t.tariffStudent, employee: t.tariffEmployee }[state.tariff] || t.tariffGuest;
}

/** Sprung in den Speiseplan nur, wenn das Gericht dort auch zu sehen ist (Tag und Mensa). */
function getJumpButtonHTML(entry, mask, state) {
  const isOnMenu = getAllowedMenuDates(state.menuData, state.todayIso).some((day) => day.date === entry.date);
  const isInMyCanteens = getMaskCanteens(index, entry.mask & mask).some((key) => state.selectedCanteens.includes(key));
  if (!isOnMenu || !isInMyCanteens) return '';
  return `<br><button type="button" data-action="archive-jump" data-date="${escapeHtml(entry.date)}" class="text-btn font-medium text-ink underline underline-offset-2 dark:text-nighttext">${escapeHtml(getT(state).archiveJump)}</button>`;
}

function getDatesHTML(dish, timeline, mask, state) {
  const t = getT(state);
  if (timeline.past.length === 0) return '';
  const showAll = view.allDates.has(dish.key) || timeline.past.length <= ARCHIVE_DATES_PREVIEW;
  const entries = showAll ? timeline.past : timeline.past.slice(0, ARCHIVE_DATES_PREVIEW);
  const groups = groupByMonth(entries)
    .map((group) => `
      <h4 class="mt-3 font-medium">${escapeHtml(formatMonth(group.month, state))}</h4>
      <ul>
        ${group.entries.map((entry) => `
          <li class="flex gap-3 py-0.5">
            <span class="w-14 shrink-0">${escapeHtml(formatDate(entry.date, state, { weekday: 'short', day: 'numeric' }))}</span>
            <span class="min-w-0 text-muted dark:text-nightmuted">${escapeHtml(formatCanteens(entry.mask & mask))}</span>
          </li>
        `).join('')}
      </ul>
    `)
    .join('');
  const more = showAll
    ? ''
    : `<button type="button" data-action="archive-all-dates" data-dish="${escapeHtml(dish.key)}" class="btn btn-secondary mt-3">${escapeHtml(t.archiveAllDates.replace('{count}', timeline.past.length))}</button>`;
  return `<h3 class="mt-4 border-b border-line pb-1 text-muted dark:border-nightline dark:text-nightmuted">${escapeHtml(t.archiveDatesTitle)}</h3>${groups}${more}`;
}

// --- Reiter "Preise" ---

function renderPrices(state, body) {
  const t = getT(state);
  const series = getPriceSeries(index.prices, state.tariff, state.todayIso);
  body.innerHTML = `
    <h3 class="text-[17px] font-medium leading-snug">${escapeHtml(t.archivePricesTitle)}</h3>
    <p class="mt-1 text-[14px] leading-snug text-muted dark:text-nightmuted">${escapeHtml(t.archivePricesDesc.replace('{tariff}', getTariffName(state)))}</p>
    <div id="archive-chart-readout" class="mt-4 min-h-[44px]"></div>
    <div id="archive-chart-box" class="mt-2"></div>
    <p class="mt-3 text-[14px] leading-snug">${escapeHtml(t.archivePricesNote)}</p>
    <details class="mt-3 border-t border-line dark:border-nightline">
      <summary class="flex min-h-[44px] items-center justify-between text-[15px]">${escapeHtml(t.archivePricesTable)}<span class="text-[20px]">${getIconHTML('expand_more')}</span></summary>
      ${getPriceTableHTML(series, state)}
    </details>
  `;
  const box = document.getElementById('archive-chart-box');
  const width = Math.max(300, Math.round(box.clientWidth) || 358);
  chart = { series, width, step: (width - CHART_LEFT - CHART_RIGHT) / Math.max(1, series.length - 1) };
  box.innerHTML = getPriceChartSVG(state);
  renderChartReadout(state, series.length - 1, false);
}

function getPriceTableHTML(series, state) {
  const t = getT(state);
  const cell = 'py-1.5 pl-2 text-right';
  const rows = [...series].reverse().map(({ month, values }) => `
    <tr class="border-t border-line dark:border-nightline">
      <th scope="row" class="py-1.5 text-left font-normal">${escapeHtml(formatDate(month, state, { month: 'short', year: 'numeric' }))}</th>
      ${values.map((value) => `<td class="${cell}">${value == null ? '–' : formatPrice(value)}</td>`).join('')}
    </tr>
  `).join('');
  return `
    <table class="mb-4 w-full text-[14px]">
      <thead><tr>
        <th scope="col" class="py-1.5 text-left font-medium">${escapeHtml(t.archiveMonthLabel)}</th>
        ${PRICE_LINES.map((line) => `<th scope="col" class="${cell} font-medium">${escapeHtml(t[line.labelKey])}</th>`).join('')}
      </tr></thead>
      <tbody>${rows}</tbody>
    </table>
  `;
}

/** Schiebt Beschriftungen auseinander, die näher als `gap` beieinander liegen. */
function spreadLabels(labels, gap, max) {
  const sorted = [...labels].sort((a, b) => a.y - b.y);
  for (let i = 1; i < sorted.length; i++) sorted[i].y = Math.max(sorted[i].y, sorted[i - 1].y + gap);
  const overflow = sorted.length > 0 ? sorted[sorted.length - 1].y - max : 0;
  if (overflow > 0) sorted.forEach((label) => { label.y -= overflow; });
  return labels;
}

function getPriceChartSVG(state) {
  const t = getT(state);
  const { series, width, step } = chart;
  const all = series.flatMap((point) => point.values).filter((v) => v != null);
  if (all.length === 0) return '';
  const min = Math.floor(Math.min(...all) - 0.05);
  const max = Math.ceil(Math.max(...all) + 0.05);
  const bottom = CHART_HEIGHT - CHART_BOTTOM;
  const x = (i) => CHART_LEFT + i * step;
  const y = (value) => bottom - ((value - min) / (max - min)) * (bottom - CHART_TOP);
  const right = width - CHART_RIGHT;

  const grid = Array.from({ length: max - min + 1 }, (_, i) => min + i).map((value) => `
    <line x1="${CHART_LEFT}" x2="${right}" y1="${y(value)}" y2="${y(value)}" class="stroke-line dark:stroke-nightline" />
    <text x="${CHART_LEFT - 8}" y="${y(value) + 4}" text-anchor="end">${value} €</text>
  `).join('');

  const every = Math.max(1, Math.ceil(40 / step));
  const months = series.map((point, i) => (
    (series.length - 1 - i) % every === 0
      ? `<text x="${x(i)}" y="${CHART_HEIGHT - 6}" text-anchor="middle">${escapeHtml(formatDate(point.month, state, { month: 'short' }).replace('.', ''))}</text>`
      : ''
  )).join('');

  const lines = PRICE_LINES.map((line, s) => {
    let path = '';
    let pen = 'M';
    series.forEach((point, i) => {
      if (point.values[s] == null) {
        pen = 'M';
        return;
      }
      path += `${pen}${x(i).toFixed(1)} ${y(point.values[s]).toFixed(1)}`;
      pen = 'L';
    });
    return `<path d="${path}" fill="none" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" class="${line.stroke}" />`;
  }).join('');

  const ends = PRICE_LINES.map((line, s) => {
    const last = series.findLastIndex((point) => point.values[s] != null);
    return last === -1 ? null : { line, x: x(last), dotY: y(series[last].values[s]), y: y(series[last].values[s]) };
  }).filter(Boolean);
  const labels = spreadLabels(ends, 15, bottom).map((end) => `
    <circle cx="${end.x}" cy="${end.dotY}" r="4" class="${end.line.fill}" />
    <text x="${right + 10}" y="${end.y + 4}" class="fill-ink dark:fill-nighttext">${escapeHtml(t[end.line.labelKey])}</text>
  `).join('');

  return `
    <svg id="archive-chart" viewBox="0 0 ${width} ${CHART_HEIGHT}" role="img" aria-label="${escapeHtml(t.archiveChartAria)}" class="block w-full touch-pan-y fill-muted text-[12px] dark:fill-nightmuted">
      <rect width="${width}" height="${CHART_HEIGHT}" fill="transparent" />
      ${grid}${months}
      <line id="archive-chart-cursor" x1="0" x2="0" y1="${CHART_TOP}" y2="${bottom}" class="hidden stroke-muted dark:stroke-nightmuted" />
      ${lines}${labels}
    </svg>
  `;
}

function renderChartReadout(state, position, showCursor) {
  const t = getT(state);
  const readout = document.getElementById('archive-chart-readout');
  const point = chart.series[position];
  if (!readout || !point) return;
  readout.innerHTML = `
    <p class="text-[14px] font-medium">${escapeHtml(formatMonth(point.month, state))}</p>
    <ul class="flex flex-wrap gap-x-4 text-[14px]">
      ${PRICE_LINES.map((line, s) => `
        <li class="flex items-center gap-1.5">
          <svg aria-hidden="true" viewBox="0 0 14 4" class="h-1 w-3.5"><path d="M1 2h12" stroke-width="3" stroke-linecap="round" class="${line.stroke}" /></svg>
          <span class="font-medium">${point.values[s] == null ? '–' : formatPrice(point.values[s])}</span>
          <span class="text-muted dark:text-nightmuted">${escapeHtml(t[line.labelKey])}</span>
        </li>
      `).join('')}
    </ul>
  `;
  const cursor = document.getElementById('archive-chart-cursor');
  if (cursor && showCursor) {
    const x = CHART_LEFT + position * chart.step;
    cursor.setAttribute('x1', x);
    cursor.setAttribute('x2', x);
    cursor.classList.remove('hidden');
  }
}
