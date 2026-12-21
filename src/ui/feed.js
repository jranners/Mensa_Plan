import { CANTEENS } from '../../data/canteens.js';
import {
  classifyDish,
  isDishExpired,
  getDishesServiceWindow,
  cleanDishNameForFavorite,
  getCustomFields
} from '../lib/dish.js';
import {
  getCanteenKeyFromDish,
  formatDistance,
  normalizeCanteenOrder,
  getCanteenRouteUrl
} from '../lib/canteen-match.js';
import { getCanteenHoursForDay, getCanteenOpenStatus } from '../lib/hours.js';
import {
  getDayOfWeekFromIso,
  formatDateHeader,
  formatDateSelector,
  getBerlinHourDecimal,
  getAllowedMenuDates,
  getHomeDate
} from '../lib/dates.js';
import {
  dishMatchesSearchAndQuickFilters,
  hasMatchingFavoriteOnDay
} from '../lib/filters.js';
import { getNoticesForCanteen } from '../lib/notices.js';
import { isFavoriteV2 } from '../lib/storage.js';
import { escapeHtml } from '../lib/html.js';
import { getIconHTML } from './icons.js';
import {
  getDateHeaderHTML,
  renderSectionHeader,
  renderMainDishCard,
  renderCompactDishCard
} from './cards.js';

// So viele Beilagen bzw. Desserts sind ohne Aufklappen sichtbar
const VISIBLE_EXTRAS = 3;

/**
 * Renders the announcement banner from `data/announcements.json`.
 * Keeps announcements visible for up to 14 days (or until `item.validUntil`).
 *
 * @param {Array} announcements
 * @param {object} state
 */
export function renderAnnouncements(announcements, state) {
  const container = document.getElementById('announcement-banner-container');
  if (!container) return;

  if (!Array.isArray(announcements) || announcements.length === 0) {
    container.innerHTML = '';
    return;
  }

  let dismissed = [];
  try {
    dismissed = JSON.parse(localStorage.getItem('kstw_dismissed_announcements') || '[]');
  } catch {
    dismissed = [];
  }

  const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
  const now = Date.now();
  const todayIso = state.todayIso || '';

  const visibleAnnouncements = announcements.filter((item) => {
    if (!item || typeof item !== 'object') return false;
    const id = `${item.topic}_${item.content}`.substring(0, 60);
    if (dismissed.includes(id)) return false;

    if (item.validUntil && todayIso && item.validUntil < todayIso) {
      return false;
    }

    if (item.dateFetched) {
      const fetchedTime = new Date(item.dateFetched).getTime();
      if (!isNaN(fetchedTime) && now - fetchedTime > MAX_AGE_MS) {
        return false;
      }
    }
    return true;
  });

  if (visibleAnnouncements.length === 0) {
    container.innerHTML = '';
    return;
  }

  const t = state.translations[state.lang];
  const locale = state.lang === 'en' ? 'en-GB' : 'de-DE';

  container.innerHTML = visibleAnnouncements
    .map((item) => {
      const id = `${item.topic}_${item.content}`.substring(0, 60);
      let dateStr = '';
      if (item.dateFetched) {
        const d = new Date(item.dateFetched);
        if (!isNaN(d.getTime())) {
          const dayMonth = new Intl.DateTimeFormat(locale, {
            timeZone: 'Europe/Berlin',
            day: '2-digit',
            month: '2-digit'
          }).format(d);
          const time = new Intl.DateTimeFormat(locale, {
            timeZone: 'Europe/Berlin',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false
          }).format(d);
          dateStr = `${t.announcementAsOf} ${dayMonth}, ${time}${t.announcementTimeSuffix}`;
        }
      }

      return `
        <div class="card relative mb-2 border-l-4 border-l-sun py-2.5 pl-3 pr-12">
          <p class="text-[15px] font-medium leading-snug">${escapeHtml(item.topic)}</p>
          <p class="mt-0.5 whitespace-pre-line break-words text-[14px] leading-snug">${escapeHtml(item.content)}</p>
          ${dateStr ? `<p class="mt-1 text-[13px] text-muted dark:text-nightmuted">${escapeHtml(dateStr)}</p>` : ''}
          <button type="button" data-action="dismiss-announcement" data-id="${escapeHtml(id)}" aria-label="${escapeHtml(t.closeBtn)}" class="icon-btn absolute right-1 top-1">
            ${getIconHTML('close')}
          </button>
        </div>
      `;
    })
    .join('');
}

/**
 * Renders the offline / stale cache warning banner.
 *
 * @param {object} state
 */
export function renderOfflineBanner(state) {
  const container = document.getElementById('offline-banner-container');
  if (!container) return;

  if (!state.isOffline) {
    container.innerHTML = '';
    return;
  }

  const t = state.translations[state.lang];
  let subtitle = t.offlineCachedHint;
  if (state.cacheTimestamp) {
    const d = new Date(state.cacheTimestamp);
    if (!isNaN(d.getTime())) {
      const locale = state.lang === 'en' ? 'en-GB' : 'de-DE';
      const timeStr = new Intl.DateTimeFormat(locale, {
        timeZone: 'Europe/Berlin',
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      }).format(d);
      subtitle = `${t.offlineCachedAt} ${timeStr}${t.hoursSuffix}`;
    }
  }

  container.innerHTML = `
    <div role="status" class="card flex items-center justify-between gap-3 py-1.5 pl-3 pr-1.5">
      <p class="min-w-0 text-[14px] leading-snug">
        <span class="font-medium">${escapeHtml(t.offlineBannerTitle)}.</span> ${escapeHtml(subtitle)}
      </p>
      <button type="button" data-action="retry-fetch" class="btn btn-secondary shrink-0 px-4">${escapeHtml(t.offlineRetryBtn)}</button>
    </div>
  `;
}

/**
 * Renders loading skeletons in `#main-feed`.
 */
export function renderSkeletons() {
  const feed = document.getElementById('main-feed');
  if (!feed) return;
  const card = `
    <div class="card p-4">
      <div class="skeleton h-5 w-3/4"></div>
      <div class="skeleton mt-3 h-4 w-1/2"></div>
      <div class="skeleton mt-3 h-4 w-1/3"></div>
    </div>
  `;
  feed.innerHTML = `
    <div class="mt-5" aria-hidden="true">
      <div class="skeleton h-6 w-40"></div>
      <div class="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">${card.repeat(6)}</div>
    </div>
  `;
}

/**
 * Renders an error state in `#main-feed`.
 *
 * @param {string} msg
 * @param {object} state
 */
export function renderError(msg, state) {
  const feed = document.getElementById('main-feed');
  if (!feed) return;
  const t = state.translations[state.lang];
  feed.innerHTML = `
    <div role="alert" class="card mt-5 p-4">
      <p class="text-[17px] font-medium">${escapeHtml(msg)}</p>
      <button type="button" data-action="retry-fetch" class="btn btn-primary mt-3">${escapeHtml(t.retryBtn)}</button>
    </div>
  `;
}

/**
 * Renders the horizontal date bar.
 * The favorite mark appears only on days where a favorite dish matches the
 * user's selected canteens and active filters (`hasMatchingFavoriteOnDay`).
 *
 * @param {object} state
 */
export function renderDateSelector(state) {
  const homeDate = getHomeDate(state.menuData, state.todayIso);
  const todayBtn = document.getElementById('today-btn');
  if (todayBtn) {
    const canJump = homeDate === state.todayIso && state.activeDate !== state.todayIso;
    todayBtn.classList.toggle('hidden', !canJump);
  }

  const container = document.getElementById('date-selector-container');
  if (!container) return;

  if (!state.menuData || state.menuData.length === 0) {
    container.innerHTML = '';
    return;
  }

  const t = state.translations[state.lang];
  const days = getAllowedMenuDates(state.menuData, state.todayIso);
  // Ohne kommende Gerichte (Ferien) ist heute der Starttag und muss wählbar sein
  if (homeDate === state.todayIso && !days.some((d) => d.date === state.todayIso)) {
    days.push({ date: state.todayIso, dishes: [] });
    days.sort((a, b) => a.date.localeCompare(b.date));
  }

  container.innerHTML = days
    .map((day) => {
      const isSelected = day.date === state.activeDate;
      const label = formatDateSelector(day.date, state.todayIso, state.lang);
      const hasFav = hasMatchingFavoriteOnDay(day, state, CANTEENS, isFavoriteV2);
      const ariaLabel = `${formatDateHeader(day.date, state.lang)}${hasFav ? `, ${t.favoriteOnDay}` : ''}`;

      return `
        <button type="button" data-action="select-date" data-date="${escapeHtml(day.date)}" aria-pressed="${isSelected ? 'true' : 'false'}" aria-label="${escapeHtml(ariaLabel)}" class="day-btn">
          <span class="text-[13px] leading-none">${escapeHtml(label.dayName)}</span>
          <span class="text-[16px] leading-none">${escapeHtml(label.dayNum)}</span>
          ${hasFav ? `<span class="absolute right-1 top-1 text-[10px]" title="${escapeHtml(t.favoriteOnDay)}">${getIconHTML('favorite')}</span>` : ''}
        </button>
      `;
    })
    .join('');
}

/**
 * Renders the diet chips (Alles, Vegetarisch, Vegan).
 *
 * @param {object} state
 */
export function renderDietToggle(state) {
  const container = document.getElementById('diet-toggle-container');
  if (!container) return;
  const t = state.translations[state.lang];

  container.innerHTML = [
    ['all', t.dietAll],
    ['vegetarian', t.vegetarian],
    ['vegan', t.vegan]
  ]
    .map(
      ([key, label]) =>
        `<button type="button" data-action="select-diet" data-diet="${key}" aria-pressed="${state.diet === key ? 'true' : 'false'}" class="chip">${escapeHtml(label)}</button>`
    )
    .join('');
}

/**
 * Renders the quick filter chips and, only while the search is open, the search field in the header.
 *
 * @param {object} state
 */
export function renderQuickFilterBar(state) {
  const t = state.translations[state.lang];

  const container = document.getElementById('quick-filter-container');
  if (container) {
    container.innerHTML = [
      ['favoritesOnly', t.quickFilterFavorites],
      ['under250', t.quickFilterBudget]
    ]
      .map(
        ([key, label]) =>
          `<button type="button" data-action="quick-filter-toggle" data-filter="${key}" aria-pressed="${state[key] ? 'true' : 'false'}" class="chip">${escapeHtml(label)}</button>`
      )
      .join('');
  }

  const searchContainer = document.getElementById('search-container');
  if (!searchContainer) return;

  const query = state.searchQuery || '';
  if (!state.searchOpen && !query) {
    searchContainer.innerHTML = '';
    return;
  }

  // Unverändertes Feld stehen lassen, sonst springt der Cursor
  const input = document.getElementById('dish-search-input');
  if (input?.isConnected && input.value === query && input.placeholder === t.searchPlaceholder) return;

  searchContainer.innerHTML = `
    <div class="relative">
      <input id="dish-search-input" type="search" value="${escapeHtml(query)}" placeholder="${escapeHtml(t.searchPlaceholder)}" aria-label="${escapeHtml(t.searchPlaceholder)}" autocomplete="off" enterkeyhint="search" class="text-field pr-11"/>
      <button type="button" id="search-clear-btn" data-action="clear-search" aria-label="${escapeHtml(t.clearSearchAria)}" class="icon-btn absolute right-0.5 top-1/2 -translate-y-1/2 ${query ? '' : 'hidden'}">
        ${getIconHTML('close')}
      </button>
    </div>
  `;
}

/**
 * Meldungen einer Mensa als Streifen unter dem Mensa-Kopf.
 *
 * @param {object} canteen
 * @param {object} state
 * @returns {string}
 */
function renderNotices(canteen, state) {
  const t = state.translations[state.lang];
  return getNoticesForCanteen(state.notices, canteen, state.activeDate, state.lang)
    .map((text) => `<p role="note" aria-label="${escapeHtml(t.noticeLabel)}" class="notice-strip mt-2">${escapeHtml(text)}</p>`)
    .join('');
}

/**
 * Status und Ausgabezeit einer Mensa als Text mit Statuspunkt.
 *
 * @param {object|null} hours - Ergebnis von getCanteenHoursForDay oder getDishesServiceWindow
 * @param {object|null} serviceWindow
 * @param {object} state
 * @returns {string}
 */
function renderHours(hours, serviceWindow, state) {
  if (!hours || hours.isOpenToday === false) return '';
  const t = state.translations[state.lang];
  const range = (hours.formatted || `${hours.label || ''}${t.hoursSuffix}`).replace(/\s+-\s+/g, '–');
  const hoursText = hours.note ? `${range} (${hours.note.replace(/(\d) - (\d)/g, '$1–$2')})` : range;
  const title = hours.openHours ? ` title="${escapeHtml(`${t.buildingHoursLabel}: ${hours.openHours}`)}"` : '';

  let dotClass = '';
  let text = `${t.servingHoursLabel} ${hoursText}`;

  if (state.activeDate === state.todayIso) {
    const currentHour = getBerlinHourDecimal();
    const status = getCanteenOpenStatus(hours, currentHour);
    const endHour = Math.max(hours.extendedEndHour || hours.endHour || 0, serviceWindow ? serviceWindow.endHour : 0);
    dotClass = 'bg-linie-grau';
    if (status.isOpen) {
      const isClosingSoon = status.minutesUntilClose !== null && status.minutesUntilClose <= 30;
      dotClass = isClosingSoon ? 'bg-linie-orange' : 'bg-linie-gruen';
      text = `${isClosingSoon ? t.statusClosingSoon : t.statusOpen} · ${hoursText}`;
    } else if (currentHour >= endHour) {
      text += ` · ${t.dishTimeEnded}`;
    }
  }

  const dot = dotClass ? `<span class="mr-1.5 inline-block h-2.5 w-2.5 rounded-full ${dotClass}" aria-hidden="true"></span>` : '';
  return `<span${title}>${dot}${escapeHtml(text)}</span>`;
}

/**
 * Kopf einer Mensa: Name, eine Textzeile mit Status und Route, Knopf zum Teilen.
 *
 * @param {string} canteenKey
 * @param {object} canteen
 * @param {object} state
 * @param {{ hoursHTML: string, canShare: boolean }} options
 * @returns {string}
 */
function renderCanteenHead(canteenKey, canteen, state, { hoursHTML, canShare }) {
  const t = state.translations[state.lang];
  const parts = hoursHTML ? [hoursHTML] : [];

  const routeUrl = getCanteenRouteUrl(canteen);
  if (routeUrl) {
    const km = state.canteenDistancesKm?.[canteenKey];
    const label = km != null ? `${t.routeLabel} (${formatDistance(km, state.lang)})` : t.routeLabel;
    parts.push(
      `<a href="${escapeHtml(routeUrl)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(t.routeWalkingLabel)}" aria-label="${escapeHtml(`${label}, ${canteen.name}`)}" class="inline-block py-1 underline underline-offset-2 hover:text-ink dark:hover:text-white">${escapeHtml(label)}</a>`
    );
  }
  if (canteen.type === 'mensa' && canteenKey === state.nearestMensaKey) {
    parts.push(`<span>${escapeHtml(t.nearestMensaBadge)}</span>`);
  }

  return `
    <div class="flex items-start justify-between gap-2">
      <div class="min-w-0">
        <h2 class="break-words text-[20px] font-medium leading-tight">${escapeHtml(canteen.name)}</h2>
        ${parts.length > 0 ? `<p class="mt-0.5 text-[14px] leading-snug text-muted dark:text-nightmuted">${parts.join('&nbsp;· ')}</p>` : ''}
      </div>
      ${
        canShare
          ? `<button type="button" data-action="share-day-plan" data-canteen-key="${escapeHtml(canteenKey)}" aria-label="${escapeHtml(t.shareDayPlanBtn)} (${escapeHtml(canteen.name)})" title="${escapeHtml(t.shareDayPlanBtn)}" class="icon-btn -mr-2 -mt-1.5">${getIconHTML('share')}</button>`
          : ''
      }
    </div>
  `;
}

/**
 * Doppelte Einträge zusammenfassen; der Eintrag mit Angabe der Theke gewinnt.
 *
 * @param {Array<object>} dishes
 * @returns {Array<object>}
 */
function dedupeDishes(dishes) {
  const hasScreens = (dish) => (Array.isArray(dish.screens) && dish.screens.length > 0 ? 1 : 0);
  const seen = new Set();
  return [...dishes]
    .sort((a, b) => hasScreens(b) - hasScreens(a))
    .filter((dish) => {
      const section = classifyDish(dish);
      let key = `${section}::${cleanDishNameForFavorite(dish)}`;
      if (section === 'main' || section === 'meisterwerk') {
        const secondLine = (getCustomFields(dish).dish_ger_2 || '').trim().toLowerCase();
        if (secondLine) key += `::${secondLine}`;
      }
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function renderEmptyBox(title, text = '') {
  return `
    <div class="card mt-5 p-4">
      <p class="text-[17px] font-medium leading-snug">${escapeHtml(title)}</p>
      ${text ? `<p class="mt-1 text-[14px] leading-snug text-muted dark:text-nightmuted">${escapeHtml(text)}</p>` : ''}
    </div>
  `;
}

/**
 * Beilagen oder Desserts als Zeilenliste in einer Karte, ab der vierten Zeile aufklappbar.
 */
function renderCompactSection(sectionKey, dishes, isUnavailable, state, canteenKey) {
  if (dishes.length === 0) return '';
  const t = state.translations[state.lang];
  const target = `${canteenKey}-${sectionKey}`;
  const isExpanded = Boolean(state.expandedExtras?.[target]);
  const extraCount = dishes.length - VISIBLE_EXTRAS;

  const rows = dishes
    .map((dish, idx) => {
      const row = renderCompactDishCard(dish, isUnavailable(dish), state, canteenKey);
      return idx < VISIBLE_EXTRAS
        ? row
        : `<div class="${isExpanded ? '' : 'hidden'}" data-extra-item="${escapeHtml(target)}">${row}</div>`;
    })
    .join('');

  const toggle =
    extraCount > 0
      ? `
        <button type="button" data-action="toggle-extra" data-target="${escapeHtml(target)}" data-count="${extraCount}" data-expanded="${isExpanded ? 'true' : 'false'}" aria-expanded="${isExpanded ? 'true' : 'false'}" class="flex min-h-[44px] w-full items-center justify-center gap-1 text-[14px] font-medium">
          <span class="toggle-extra-text">${isExpanded ? escapeHtml(t.showLess) : `+ ${extraCount} ${escapeHtml(t.showMore)}`}</span>
          <span class="toggle-extra-icon flex text-[18px]">${getIconHTML(isExpanded ? 'expand_less' : 'expand_more')}</span>
        </button>`
      : '';

  return `
    <div class="min-w-0">
      ${renderSectionHeader(sectionKey, state)}
      <div class="card mt-3 divide-y divide-line dark:divide-nightline">${rows}${toggle}</div>
    </div>
  `;
}

/**
 * Renders the main feed of canteens and categorized dishes for `dayData`.
 *
 * @param {object} dayData
 * @param {object} state
 */
export function renderCanteenMenu(dayData, state) {
  const feed = document.getElementById('main-feed');
  const activeDateContainer = document.getElementById('active-date-container');
  if (!feed) return;

  const t = state.translations[state.lang];

  if (activeDateContainer) {
    activeDateContainer.innerHTML = getDateHeaderHTML(state.activeDate, state);
  }

  const canteens = normalizeCanteenOrder(state.selectedCanteens, CANTEENS).filter((key) => CANTEENS[key]);

  if (!dayData || !dayData.dishes || dayData.dishes.length === 0) {
    const hasNothingAhead =
      state.activeDate === state.todayIso && getHomeDate(state.menuData, state.todayIso) === state.todayIso;
    const notices = canteens
      .map((key) => ({ key, html: renderNotices(CANTEENS[key], state) }))
      .filter((entry) => entry.html)
      .map(
        ({ key, html }) => `
        <section class="mt-6" data-canteen-section="${escapeHtml(key)}">
          ${renderCanteenHead(key, CANTEENS[key], state, { hoursHTML: '', canShare: false })}
          ${html}
        </section>`
      )
      .join('');
    feed.innerHTML = renderEmptyBox(hasNothingAhead ? t.noUpcomingMenuTitle : t.noDishesDesc) + notices;
    return;
  }

  if (canteens.length === 0) {
    feed.innerHTML = renderEmptyBox(t.noMatchesTitle, t.noMatchesDesc);
    return;
  }

  const isViewingToday = state.activeDate === state.todayIso;
  const currentHour = getBerlinHourDecimal();
  const isUnavailable = (dish) => isViewingToday && isDishExpired(dish, currentHour);
  const favoriteRank = (dish) => (isFavoriteV2(cleanDishNameForFavorite(dish)) ? 1 : 0);

  feed.innerHTML = canteens
    .map((canteenKey) => {
      const canteen = CANTEENS[canteenKey];
      const allDishes = dayData.dishes.filter((dish) => getCanteenKeyFromDish(dish, canteenKey, canteen));
      const dishes = dedupeDishes(
        allDishes.filter((dish) =>
          dishMatchesSearchAndQuickFilters(dish, {
            diet: state.diet,
            allergies: state.allergies,
            excludedMeats: state.excludedMeats,
            under250: state.under250,
            favoritesOnly: state.favoritesOnly,
            isFavoriteFn: isFavoriteV2,
            tariff: state.tariff,
            searchQuery: state.searchQuery
          })
        )
      );

      // Ohne Gerichte an diesem Tag keine Aussage "Geöffnet" treffen
      let hoursHTML = '';
      if (allDishes.length > 0) {
        const serviceWindow = getDishesServiceWindow(allDishes, state.lang);
        const dayHours = getCanteenHoursForDay(canteenKey, getDayOfWeekFromIso(state.activeDate), canteen, state.lang);
        hoursHTML = renderHours(dayHours || serviceWindow, serviceWindow, state);
      }

      let bodyHTML = '';
      if (dishes.length > 0) {
        const sections = { main: [], meisterwerk: [], buffet: [], side: [], dessert: [] };
        for (const dish of dishes) (sections[classifyDish(dish)] || sections.main).push(dish);
        for (const list of Object.values(sections)) list.sort((a, b) => favoriteRank(b) - favoriteRank(a));

        const cards = ['main', 'meisterwerk', 'buffet']
          .filter((key) => sections[key].length > 0)
          .map(
            (key) =>
              renderSectionHeader(key, state) +
              sections[key]
                .map((dish) => renderMainDishCard(dish, isUnavailable(dish), state, canteenKey, sections.side))
                .join('')
          )
          .join('');
        const compact =
          renderCompactSection('side', sections.side, isUnavailable, state, canteenKey) +
          renderCompactSection('dessert', sections.dessert, isUnavailable, state, canteenKey);

        bodyHTML = `
          ${cards ? `<div class="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">${cards}</div>` : ''}
          ${compact ? `<div class="mt-4 grid grid-cols-1 items-start gap-x-3 gap-y-4 md:grid-cols-2">${compact}</div>` : ''}
        `;
      } else {
        let message = canteen.type === 'bistro' ? t.canteenNoDishesBistro : t.canteenNoDishesMensa;
        if (allDishes.length > 0) message = t.canteenNoFilterMatches.replace('{count}', String(allDishes.length));
        bodyHTML = `<p class="mt-2 text-[14px] leading-snug text-muted dark:text-nightmuted">${escapeHtml(message)}</p>`;
      }

      return `
        <section class="mt-6 first:mt-5" data-canteen-section="${escapeHtml(canteenKey)}">
          ${renderCanteenHead(canteenKey, canteen, state, { hoursHTML, canShare: dishes.some((dish) => ['main', 'meisterwerk'].includes(classifyDish(dish))) })}
          ${renderNotices(canteen, state)}
          ${bodyHTML}
        </section>
      `;
    })
    .join('');
}
