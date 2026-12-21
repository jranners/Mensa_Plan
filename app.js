import { CANTEENS } from './data/canteens.js';
import { TRANSLATIONS } from './data/translations.js';
import {
  formatPrice,
  calculateBuffetPrice,
  cleanDishNameForFavorite,
  getDishDisplayName
} from './src/lib/dish.js';
import {
  normalizeCanteenOrder,
  moveCanteenInOrder,
  computeCanteenDistances,
  getCanteenKeyFromDish
} from './src/lib/canteen-match.js';
import {
  getBerlinTodayDate,
  getFetchDateRange,
  getAllowedMenuDates,
  formatDateHeader,
  getHomeDate,
  pickActiveDate
} from './src/lib/dates.js';
import { needsRefresh } from './src/lib/lifecycle.js';
import {
  NOTICES_CACHE_KEY,
  migrateStorage,
  compactMenuPayload,
  resetAppStorage,
  getExcludedMeats,
  getFavoritesV2,
  toggleFavoriteV2,
  getTariff
} from './src/lib/storage.js';
import { sanitizeNotices } from './src/lib/notices.js';
import { applyTheme, getThemePreference, setThemePreference } from './src/lib/theme.js';
import { validateWeekMenu, validateAnnouncements } from './src/lib/validation.js';
import { captureFocus, restoreFocus, setAriaPressed, setAriaExpanded } from './src/lib/a11y.js';
import { logger } from './src/lib/logger.js';

import { getIconHTML } from './src/ui/icons.js';
import { showToast, copyTextToClipboard } from './src/ui/toast.js';
import {
  toggleTrayDish,
  clearTray,
  renderTrayBar,
  shareTraySummary,
  shareCanteenDayPlan,
  exportDishToCalendar
} from './src/ui/tray-calendar.js';
import {
  renderAnnouncements,
  renderOfflineBanner,
  renderSkeletons,
  renderError,
  renderDateSelector,
  renderDietToggle,
  renderQuickFilterBar,
  renderCanteenMenu
} from './src/ui/feed.js';
import {
  showAppMenu,
  hideAppMenu,
  showAllergens,
  closeAllergensModal
} from './src/ui/modals.js';
import {
  initOnboardingUI,
  showOnboarding,
  cancelOnboarding,
  hideOnboarding,
  checkAllergenPrompt,
  initInstallPrompt,
  renderResetButton,
  renderResetConfirm
} from './src/ui/settings.js';
import {
  CHANGELOG_VERSION,
  registerSW,
  checkUpdatedToast,
  initPullToRefresh,
  checkChangelogPrompt
} from './src/ui/sw-update.js';

// Run storage schema migration before reading state
migrateStorage();

// --- STATE MANAGEMENT ---
export const state = {
  lang: localStorage.getItem('kstw_lang') || 'de',
  selectedCanteens: [],
  diet: localStorage.getItem('kstw_diet') || 'all',
  allergies: [],
  tariff: getTariff(),
  excludedMeats: getExcludedMeats(),
  under250: false,
  favoritesOnly: false,
  searchOpen: false,
  searchQuery: '',
  favorites: getFavoritesV2(),
  tray: [],
  trayExpanded: false,
  activeDate: null,
  todayIso: getBerlinTodayDate(),
  menuData: null,
  announcementsData: null,
  notices: null,
  isFirstVisit: true,
  isOffline: false,
  cacheTimestamp: null,
  settingsDraft: null,
  nearestMensaKey: null,
  canteenDistancesKm: {},
  dishSideCombos: {},
  openComboDrawers: {},
  openDishMore: {},
  expandedExtras: {},
  statsFilterCanteen: 'selected',
  statsFilterTimeframe: 'all',
  statsFilterCategory: 'main',
  statsChartMode: 'normalized',
  statsSelectedPoint: null,
  allTimeStatsData: null,
  allTimeStatsLoading: false,
  allTimeStatsError: false,
  translations: TRANSLATIONS
};

const modalState = {
  cleanupOnboardingTrap: null,
  cleanupAllergensTrap: null,
  cleanupAppMenuTrap: null,
  cleanupStatsTrap: null,
  cleanupUpdateModal: null,
  cleanupAllergenPrompt: null,
  cleanupChangelogModal: null,
  lastAllergensTriggerEl: null
};

// Parse URL Deep-Link Params (?canteen=unimensa&date=2026-04-20)
let deepLinkCanteen = null;
let deepLinkDate = null;
let deepLinkSettings = false;
try {
  const urlParams = new URLSearchParams(window.location.search);
  const cParam = urlParams.get('canteen');
  const dParam = urlParams.get('date');
  if (cParam && CANTEENS[cParam]) {
    deepLinkCanteen = cParam;
  }
  if (dParam && /^\d{4}-\d{2}-\d{2}$/.test(dParam)) {
    deepLinkDate = dParam;
  }
  deepLinkSettings = urlParams.get('view') === 'settings';
} catch {
  // Ignore URL parsing errors
}

try {
  const savedCanteens = JSON.parse(localStorage.getItem('kstw_canteens'));
  if (Array.isArray(savedCanteens) && savedCanteens.length > 0) {
    state.selectedCanteens = normalizeCanteenOrder(savedCanteens, CANTEENS);
    state.isFirstVisit = false;
  } else {
    state.selectedCanteens = normalizeCanteenOrder(['unimensa', 'eraum'], CANTEENS);
  }
  if (deepLinkCanteen && !state.selectedCanteens.includes(deepLinkCanteen)) {
    state.selectedCanteens = normalizeCanteenOrder([deepLinkCanteen, ...state.selectedCanteens], CANTEENS);
  }
} catch {
  state.selectedCanteens = normalizeCanteenOrder(
    deepLinkCanteen ? [deepLinkCanteen, 'unimensa'] : ['unimensa', 'eraum'],
    CANTEENS
  );
}

try {
  const savedAllergies = JSON.parse(localStorage.getItem('kstw_allergies'));
  if (Array.isArray(savedAllergies)) {
    state.allergies = savedAllergies;
  }
} catch {
  state.allergies = [];
}

// --- API & CACHE FUNCTIONS ---

/**
 * Reloads `data/config.js` bypassing browser cache in case the Supabase API key rotated.
 *
 * @returns {Promise<boolean>}
 */
async function reloadSupabaseConfig() {
  try {
    const res = await fetch(`data/config.js?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return false;
    const text = await res.text();
    const urlMatch = text.match(/url:\s*["']([^"']+)["']/);
    const keyMatch = text.match(/apiKey:\s*["']([^"']+)["']/);
    const orgMatch = text.match(/orgId:\s*["']([^"']+)["']/);
    if (urlMatch && keyMatch && orgMatch) {
      window.SUPABASE_CONFIG = {
        url: urlMatch[1],
        apiKey: keyMatch[1],
        orgId: orgMatch[1]
      };
      return true;
    }
  } catch (err) {
    logger.warn('Failed to reload data/config.js:', err);
  }
  return false;
}

/**
 * Calls a public KStW Supabase RPC for a date range.
 * Retries once with a freshly reloaded `data/config.js` if HTTP 401/403 occurs.
 *
 * @param {string} name
 * @param {object} params
 * @returns {Promise<any>}
 */
async function callRpc(name, params) {
  const doRequest = () => {
    const config = window.SUPABASE_CONFIG || (typeof SUPABASE_CONFIG !== 'undefined' ? SUPABASE_CONFIG : null);
    if (!config || !config.url || !config.apiKey) {
      throw new Error('Missing Supabase configuration.');
    }
    return fetch(`${config.url}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: config.apiKey,
        Authorization: `Bearer ${config.apiKey}`,
        Prefer: 'return=representation'
      },
      body: JSON.stringify({ p_organization_id: config.orgId, ...params })
    });
  };

  let response = await doRequest();
  if ((response.status === 401 || response.status === 403) && (await reloadSupabaseConfig())) {
    response = await doRequest();
  }
  if (!response.ok) {
    throw new Error(`API HTTP Error (${name}): ${response.status}`);
  }
  return response.json();
}

function getRpcDateRange() {
  const { startIso, endIso } = getFetchDateRange();
  return { p_start_date: startIso, p_end_date: endIso };
}

const MENU_CACHE_SCHEMA = 'v3';

// JSON der gerade angezeigten, kompakten Menüdaten
let shownMenuJson = null;

function saveMenuCache(json) {
  state.cacheTimestamp = Date.now();
  try {
    localStorage.setItem('kstw_menu_cache', json);
    localStorage.setItem('kstw_menu_cache_time', String(state.cacheTimestamp));
    localStorage.setItem('kstw_menu_cache_schema', MENU_CACHE_SCHEMA);
  } catch (e) {
    logger.warn('Could not save menu cache to localStorage:', e);
  }
}

function loadMenuCache() {
  try {
    const raw = localStorage.getItem('kstw_menu_cache');
    const time = localStorage.getItem('kstw_menu_cache_time');
    const schema = localStorage.getItem('kstw_menu_cache_schema');
    if (!raw || schema !== MENU_CACHE_SCHEMA) {
      localStorage.removeItem('kstw_menu_cache');
      localStorage.removeItem('kstw_menu_cache_time');
      return null;
    }
    const parsed = JSON.parse(raw);
    const validation = validateWeekMenu(parsed);
    if (!validation.valid) {
      logger.warn('Discarding invalid cached menu payload:', validation.error);
      localStorage.removeItem('kstw_menu_cache');
      localStorage.removeItem('kstw_menu_cache_time');
      return null;
    }
    return {
      data: parsed,
      json: raw,
      timestamp: time ? parseInt(time, 10) : null
    };
  } catch {
    return null;
  }
}

async function fetchAnnouncements() {
  try {
    const res = await fetch(`data/announcements.json?t=${Date.now()}`);
    if (!res.ok) return;
    const data = await res.json();
    const validation = validateAnnouncements(data);
    if (!validation.valid) {
      logger.warn('Ignoring invalid announcements payload:', validation.error);
      return;
    }
    state.announcementsData = data;
    renderAnnouncements(data, state);
  } catch (err) {
    logger.debug('Could not load announcements:', err);
  }
}

function loadNoticesCache() {
  try {
    return sanitizeNotices(JSON.parse(localStorage.getItem(NOTICES_CACHE_KEY) || 'null'));
  } catch {
    return sanitizeNotices(null);
  }
}

/** Lädt die Meldungen der Mensen. Blockiert nie das Menü, Fehler bleiben still. */
async function fetchNotices() {
  const optional = (name) =>
    callRpc(name, getRpcDateRange()).catch((err) => {
      logger.debug('Could not load notices:', err);
      return null;
    });
  const [rules, notes] = await Promise.all([
    optional('public_get_banderole_rules'),
    optional('public_get_section_notes')
  ]);

  const fresh = sanitizeNotices({
    rules: rules || state.notices?.rules,
    notes: notes || state.notices?.notes
  });
  const json = JSON.stringify(fresh);
  if (json === JSON.stringify(state.notices)) return;

  state.notices = fresh;
  try {
    localStorage.setItem(NOTICES_CACHE_KEY, json);
  } catch {
    // Speicher voll: Meldungen gelten nur für diese Sitzung
  }
  if (state.menuData) render();
}

// --- LANGUAGE & RENDER ORCHESTRATION ---

export function applyLanguage() {
  const activeLang = (state.settingsDraft ? (state.settingsDraft.lang || state.settingsDraft.language) : state.lang) || 'de';
  const t = state.translations[activeLang] || state.translations[state.lang] || state.translations.de;
  document.documentElement.lang = activeLang;

  const setElText = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };
  const setElLabel = (id, text) => document.getElementById(id)?.setAttribute('aria-label', text);

  setElText('app-title', t.title);
  setElText('today-btn-text', t.todayBtn);
  setElLabel('today-btn', t.todayBtnAria);
  setElLabel('menu-btn', t.menuAria);
  setElLabel('search-toggle-btn', state.searchOpen ? t.searchCloseAria : t.searchOpenAria);
  setElLabel('date-nav', t.dateNavAria);
  setElLabel('filter-bar', t.filterAria);
  for (const id of ['close-onboarding-btn', 'close-allergens-modal-btn', 'close-menu-btn', 'close-stats-modal-btn']) {
    setElLabel(id, t.closeBtn);
  }

  setElText('footer-text', t.footerText);
  setElText('footer-link', t.footerLink);

  setElText('onboarding-title', state.isFirstVisit ? t.onboardingTitle : t.settingsTitle);
  setElText('onboarding-canteen-title', t.onboardingCanteenTitle);
  setElText('onboarding-canteen-hint', t.canteenListHint);
  setElText('onboarding-diet-title', t.onboardingDietTitle);
  setElText('onboarding-tariff-title', t.onboardingTariffTitle);
  setElText('onboarding-allergen-title', t.onboardingAllergenTitle);
  setElText('onboarding-allergen-desc', t.onboardingAllergenDesc);
  setElText('onboarding-allergen-warning', t.onboardingAllergenWarning);
  setElText('onboarding-lang-title', t.language);
  setElText('onboarding-theme-title', t.themeTitle);
  setElText('onboarding-reset-title', t.resetTitle);

  setElText('app-menu-title', t.menuTitle);
  setElText('menu-item-settings-title', t.menuSettings);
  setElText('menu-item-settings-desc', t.menuSettingsDesc);
  setElText('menu-item-stats-title', t.menuStats);
  setElText('menu-item-stats-desc', t.menuStatsDesc);
  const isDark = document.documentElement.classList.contains('dark');
  setElText('theme-toggle-text', isDark ? t.menuThemeLight : t.menuThemeDark);

  setElText('stats-modal-title', t.statsTitle);
  setElText('stats-modal-subheading', t.statsSubtitle);
  setElText('stats-close-footer-btn-text', t.closeBtn);

  setElText('install-title', t.installTitle);
  setElText('install-desc', t.installDesc);
  setElText('submit-onboarding-btn', state.isFirstVisit ? t.submitBtn : t.saveBtn);
}

function getActiveDay() {
  return state.menuData?.find((d) => d.date === state.activeDate) || null;
}

/**
 * Baut die genannten Teile neu auf und hält dabei den Tastaturfokus.
 *
 * @param {{ dates?: boolean, diet?: boolean, filters?: boolean, tray?: boolean, feed?: boolean }} [parts]
 */
function render({ dates = false, diet = false, filters = false, tray = false, feed = true } = {}) {
  const focus = captureFocus();
  if (dates) renderDateSelector(state);
  if (diet) renderDietToggle(state);
  if (filters) renderQuickFilterBar(state);
  if (tray) renderTrayBar(state);
  if (feed) renderCanteenMenu(getActiveDay(), state);
  restoreFocus(focus);
}

function setSearchOpen(open) {
  state.searchOpen = open;
  if (!open) state.searchQuery = '';
  const t = state.translations[state.lang];
  const btn = document.getElementById('search-toggle-btn');
  setAriaExpanded(btn, open);
  btn?.setAttribute('aria-label', open ? t.searchCloseAria : t.searchOpenAria);
  render({ dates: true, filters: true });
  if (open) {
    document.getElementById('dish-search-input')?.focus();
  } else {
    btn?.focus();
  }
}

export function renderFullApp() {
  renderOfflineBanner(state);
  if (state.announcementsData) {
    renderAnnouncements(state.announcementsData, state);
  }
  render({ dates: true, diet: true, filters: true, tray: true });
}

function selectTargetDate(days) {
  const validDays = getAllowedMenuDates(days, state.todayIso);

  if (deepLinkDate && validDays.some((d) => d.date === deepLinkDate)) {
    state.activeDate = deepLinkDate;
    deepLinkDate = null;
    return;
  }

  const validDates = validDays.map((d) => d.date);
  const allDates = Array.isArray(days) ? days.map((d) => d.date) : validDates;

  state.activeDate = pickActiveDate({
    datesWithMeals: validDates,
    allAvailableDates: allDates,
    todayIso: state.todayIso,
    previousActiveDate: state.activeDate
  });
}

/** Zeigt den gespeicherten Speiseplan, falls vorhanden. */
function renderCachedMenu() {
  const cached = loadMenuCache();
  if (!cached) return false;
  state.menuData = cached.data;
  state.cacheTimestamp = cached.timestamp;
  shownMenuJson = cached.json;
  selectTargetDate(state.menuData);
  renderFullApp();
  return true;
}

async function fetchAndRenderMenu() {
  if (!state.menuData && !renderCachedMenu()) {
    renderSkeletons();
  }

  try {
    const freshMenu = await callRpc('public_get_week_menu', {
      ...getRpcDateRange(),
      p_dedup_fields: ['name_de', 'location', 'ort_id']
    });
    const validation = validateWeekMenu(freshMenu);
    if (!validation.valid) {
      throw new Error(`Invalid RPC menu payload: ${validation.error}`);
    }

    const compactMenu = compactMenuPayload(freshMenu);
    const freshJson = JSON.stringify(compactMenu);
    const isUnchanged = freshJson === shownMenuJson;
    const previousDate = state.activeDate;

    state.isOffline = false;
    saveMenuCache(freshJson);
    if (!isUnchanged) {
      state.menuData = compactMenu;
      shownMenuJson = freshJson;
    }
    selectTargetDate(state.menuData);

    // Unveränderte Daten nicht neu aufbauen: Scrollposition und Aufgeklapptes bleiben
    if (isUnchanged && previousDate === state.activeDate) {
      renderOfflineBanner(state);
    } else {
      renderFullApp();
    }
  } catch (err) {
    logger.warn('Network fetch failed, using cache fallback if available:', err);
    if (state.menuData) {
      state.isOffline = true;
      renderOfflineBanner(state);
    } else {
      renderError(state.translations[state.lang].errorLoad, state);
    }
  }
}

function refreshAll() {
  return Promise.all([fetchAndRenderMenu(), fetchAnnouncements(), fetchNotices()]);
}

// Der Archiv-/Statistikbereich wird erst beim Öffnen geladen
let statsUi = null;

async function openStats() {
  try {
    statsUi = statsUi || (await import('./src/ui/stats-modal.js'));
    statsUi.showStatsModal(state, modalState);
  } catch (err) {
    logger.warn('Could not load stats module:', err);
    const t = state.translations[state.lang];
    showToast(t.statsLoadError, 'warning', { closeLabel: t.closeBtn });
  }
}

async function handleShareDish(dishName, dishPrice, canteenKey) {
  const canteenName = CANTEENS[canteenKey]?.name || 'KStW Mensa';
  const dateLabel = formatDateHeader(state.activeDate, state.lang);

  const shareUrl = new URL(window.location.origin + window.location.pathname);
  if (canteenKey) shareUrl.searchParams.set('canteen', canteenKey);
  if (state.activeDate) shareUrl.searchParams.set('date', state.activeDate);

  const title = dishPrice ? `${dishName} (${dishPrice})` : dishName;
  const shareText = `${title}\n${canteenName}, ${dateLabel}\n${shareUrl.toString()}`;

  if (navigator.share) {
    try {
      await navigator.share({
        title: `${dishName} – ${canteenName}`,
        text: shareText
      });
      return;
    } catch (err) {
      if (err.name === 'AbortError') return;
    }
  }

  await copyTextToClipboard(shareText, state);
}

function findDishByKey(dishKey) {
  if (!state.menuData) return null;
  const activeDay = state.menuData.find((d) => d.date === state.activeDate);
  const days = activeDay ? [activeDay, ...state.menuData] : state.menuData;
  for (const day of days) {
    if (!day.dishes) continue;
    for (const d of day.dishes) {
      const key = `${d.id}::${cleanDishNameForFavorite(d)}`;
      if (key === dishKey || String(d.id) === dishKey) {
        return d;
      }
    }
  }
  return null;
}

/** Berechnet Entfernungen zu allen Mensen und merkt sich die nächste der gewählten Mensen. */
function applyUserCoords(lat, lon) {
  const { distancesKm, nearestMensaKey } = computeCanteenDistances(Object.keys(CANTEENS), CANTEENS, lat, lon);
  const [nearestSelected] = state.selectedCanteens
    .filter((key) => CANTEENS[key]?.type === 'mensa' && distancesKm[key] != null)
    .sort((a, b) => distancesKm[a] - distancesKm[b]);
  state.canteenDistancesKm = distancesKm;
  state.nearestMensaKey = nearestSelected || nearestMensaKey;
}

export function updateUserLocationDistances({ silent = false } = {}) {
  const t = state.translations[state.lang] || TRANSLATIONS.de;
  if (!navigator.geolocation || !navigator.geolocation.getCurrentPosition) {
    if (!silent) {
      showToast(t.geoErrorToast || 'Standortzugriff nicht verfügbar', 'warning', { closeLabel: t.closeBtn });
    }
    return;
  }

  navigator.geolocation.getCurrentPosition(
    (position) => {
      const lat = position.coords.latitude;
      const lon = position.coords.longitude;
      try {
        sessionStorage.setItem('kstw_user_coords', JSON.stringify({ lat, lon }));
      } catch {
        // ignore sessionStorage errors
      }

      applyUserCoords(lat, lon);

      if (!silent) {
        showToast(t.sortedByDistanceToast || 'Entfernungen berechnet', 'check_circle', { closeLabel: t.closeBtn });
      }

      render();
    },
    (_err) => {
      if (!silent) {
        showToast(t.geoErrorToast || 'Standort konnte nicht ermittelt werden', 'warning', { closeLabel: t.closeBtn });
      }
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
  );
}

// --- EVENT LISTENERS ---

function setupEventListeners() {
  document.addEventListener('click', (e) => {
    const actionBtn = e.target.closest('[data-action]');
    if (!actionBtn) return;

    const action = actionBtn.getAttribute('data-action');

    switch (action) {
      case 'jump-today': {
        state.activeDate = getHomeDate(state.menuData, state.todayIso);
        render({ dates: true, tray: true });
        window.scrollTo({ top: 0, behavior: 'smooth' });
        break;
      }
      case 'select-date': {
        const d = actionBtn.getAttribute('data-date');
        if (d && d !== state.activeDate) {
          state.activeDate = d;
          render({ dates: true, tray: true });
        }
        break;
      }
      case 'select-diet': {
        const diet = actionBtn.getAttribute('data-diet');
        if (diet && diet !== state.diet) {
          state.diet = diet;
          localStorage.setItem('kstw_diet', diet);
          render({ dates: true, diet: true });
        }
        break;
      }
      case 'quick-filter-toggle': {
        const filterKey = actionBtn.getAttribute('data-filter');
        if (filterKey === 'favoritesOnly' || filterKey === 'under250') {
          state[filterKey] = !state[filterKey];
          render({ dates: true, filters: true });
        }
        break;
      }
      case 'toggle-search': {
        setSearchOpen(!state.searchOpen);
        break;
      }
      case 'clear-search': {
        state.searchQuery = '';
        render({ dates: true, filters: true });
        document.getElementById('dish-search-input')?.focus();
        break;
      }
      case 'toggle-theme': {
        const pref = document.documentElement.classList.contains('dark') ? 'light' : 'dark';
        setThemePreference(pref);
        applyTheme(pref);
        applyLanguage();
        break;
      }
      case 'buffet-preset': {
        const grams = parseInt(actionBtn.getAttribute('data-grams'), 10);
        const calcContainer = actionBtn.closest('[data-buffet-calc]');
        if (calcContainer && !isNaN(grams)) {
          const rate = parseFloat(calcContainer.getAttribute('data-rate'));
          const resultEl = calcContainer.querySelector('[data-buffet-result]');
          if (resultEl && !isNaN(rate)) {
            const total = formatPrice(calculateBuffetPrice(rate, grams));
            resultEl.textContent = `${grams} g ≈ ${total}`;
          }
          calcContainer.querySelectorAll('[data-action="buffet-preset"]').forEach((btn) => {
            const isSelected = parseInt(btn.getAttribute('data-grams'), 10) === grams;
            setAriaPressed(btn, isSelected);
          });
        }
        break;
      }
      case 'favorite-toggle': {
        const dishName = actionBtn.getAttribute('data-dish-name');
        if (dishName) {
          const isAdded = toggleFavoriteV2(dishName);
          state.favorites = getFavoritesV2();
          const t = state.translations[state.lang];
          showToast(isAdded ? t.favoriteAddedToast : t.favoriteRemovedToast, isAdded ? 'favorite' : 'favorite_border', {
            closeLabel: t.closeBtn
          });
          render({ dates: true });
        }
        break;
      }
      case 'share-dish': {
        const dishName = actionBtn.getAttribute('data-dish-name');
        const dishPrice = actionBtn.getAttribute('data-dish-price');
        const canteenKey = actionBtn.getAttribute('data-canteen-key');
        if (dishName) {
          handleShareDish(dishName, dishPrice, canteenKey);
        }
        break;
      }
      case 'share-day-plan': {
        const canteenKey = actionBtn.getAttribute('data-canteen-key');
        if (canteenKey) {
          shareCanteenDayPlan(state, canteenKey);
        }
        break;
      }
      case 'tray-toggle': {
        const dishKey = actionBtn.getAttribute('data-dish-key');
        const canteenKey = actionBtn.getAttribute('data-canteen-key') || '';
        const mealName = actionBtn.getAttribute('data-meal-name') || '';
        const dish = findDishByKey(dishKey);
        if (dish) {
          const wasOnTray = Array.isArray(state.tray) && state.tray.some((item) => item.key === dishKey);
          toggleTrayDish(state, dishKey, dish, canteenKey, mealName);
          if (!wasOnTray && state.dishSideCombos && Array.isArray(state.dishSideCombos[dishKey])) {
            const sideCleanNames = state.dishSideCombos[dishKey];
            const activeDay = state.menuData
              ? state.menuData.find((d) => d.date === state.activeDate)
              : null;
            if (activeDay && Array.isArray(activeDay.dishes)) {
              for (const sName of sideCleanNames) {
                const sideDish =
                  activeDay.dishes.find(
                    (d) =>
                      cleanDishNameForFavorite(d) === sName &&
                      (!canteenKey || getCanteenKeyFromDish(d, canteenKey, CANTEENS[canteenKey]))
                  ) ||
                  activeDay.dishes.find((d) => cleanDishNameForFavorite(d) === sName);

                if (sideDish) {
                  const sKey = `${sideDish.id}::${cleanDishNameForFavorite(sideDish)}`;
                  const alreadyOnTray = state.tray.some((item) => item.key === sKey);
                  if (!alreadyOnTray) {
                    toggleTrayDish(
                      state,
                      sKey,
                      sideDish,
                      canteenKey,
                      getDishDisplayName(sideDish, state.lang)
                    );
                  }
                }
              }
            }
          }
          render();
        }
        break;
      }
      case 'tray-remove-item': {
        const dishKey = actionBtn.getAttribute('data-dish-key');
        if (dishKey && Array.isArray(state.tray)) {
          state.tray = state.tray.filter((item) => item.key !== dishKey);
          render({ tray: true });
        }
        break;
      }
      case 'tray-expand-toggle': {
        state.trayExpanded = !state.trayExpanded;
        render({ tray: true, feed: false });
        break;
      }
      case 'tray-clear': {
        clearTray(state);
        render();
        break;
      }
      case 'tray-share': {
        shareTraySummary(state);
        break;
      }
      case 'export-calendar': {
        const dishKey = actionBtn.getAttribute('data-dish-key');
        const canteenKey = actionBtn.getAttribute('data-canteen-key') || '';
        const dish = findDishByKey(dishKey);
        if (dish) {
          exportDishToCalendar(dish, state.activeDate, canteenKey, state);
        }
        break;
      }
      case 'open-menu': {
        showAppMenu(modalState);
        break;
      }
      case 'close-menu': {
        hideAppMenu(modalState);
        break;
      }
      case 'menu-open-settings': {
        hideAppMenu(modalState, false);
        showOnboarding(false, state, modalState, applyLanguage);
        break;
      }
      case 'menu-open-stats': {
        hideAppMenu(modalState, false);
        openStats();
        break;
      }
      case 'close-stats-modal': {
        statsUi?.hideStatsModal(modalState);
        break;
      }
      case 'stats-timeframe': {
        const tf = actionBtn.getAttribute('data-timeframe');
        if (tf && tf !== state.statsFilterTimeframe) {
          state.statsFilterTimeframe = tf;
          state.statsSelectedPoint = null;
          if (tf === 'all-time' && !state.allTimeStatsData) {
            statsUi?.loadAllTimeStats(state);
          } else {
            statsUi?.renderStatsContent(state);
          }
        }
        break;
      }
      case 'stats-category': {
        const cat = actionBtn.getAttribute('data-category');
        if (cat && cat !== state.statsFilterCategory) {
          state.statsFilterCategory = cat;
          statsUi?.renderStatsContent(state);
        }
        break;
      }
      case 'stats-canteen-scope': {
        const sc = actionBtn.getAttribute('data-scope');
        if (sc && sc !== state.statsFilterCanteen) {
          state.statsFilterCanteen = sc;
          state.statsSelectedPoint = null;
          statsUi?.renderStatsContent(state);
        }
        break;
      }
      case 'stats-chart-mode': {
        const m = actionBtn.getAttribute('data-mode');
        if (m && m !== state.statsChartMode) {
          state.statsChartMode = m;
          statsUi?.renderStatsContent(state);
        }
        break;
      }
      case 'stats-chart-point': {
        const month = actionBtn.getAttribute('data-month');
        const diet = actionBtn.getAttribute('data-diet');
        if (month && diet) {
          const cur = state.statsSelectedPoint;
          if (cur && cur.month === month && cur.diet === diet) {
            state.statsSelectedPoint = null;
          } else {
            state.statsSelectedPoint = { month, diet };
          }
          statsUi?.renderStatsContent(state);
        }
        break;
      }
      case 'stats-retry-alltime': {
        state.allTimeStatsData = null;
        statsUi?.loadAllTimeStats(state);
        break;
      }
      case 'radar-jump': {
        const targetDate = actionBtn.getAttribute('data-date');
        if (targetDate) {
          statsUi?.hideStatsModal(modalState);
          state.activeDate = targetDate;
          renderFullApp();
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
        break;
      }
      case 'select-lang': {
        const l = actionBtn.getAttribute('data-lang');
        if (l) {
          if (state.settingsDraft) {
            state.settingsDraft.lang = l;
          } else {
            state.lang = l;
          }
          initOnboardingUI(state, applyLanguage);
        }
        break;
      }
      case 'onboarding-diet': {
        const d = actionBtn.getAttribute('data-diet');
        if (d) {
          if (state.settingsDraft) {
            state.settingsDraft.diet = d;
          } else {
            state.diet = d;
          }
          initOnboardingUI(state, applyLanguage);
        }
        break;
      }
      case 'onboarding-tariff': {
        const tariff = actionBtn.getAttribute('data-tariff');
        if (tariff) {
          if (state.settingsDraft) {
            state.settingsDraft.tariff = tariff;
          } else {
            state.tariff = tariff;
          }
          initOnboardingUI(state, applyLanguage);
        }
        break;
      }
      case 'onboarding-theme': {
        const pref = actionBtn.getAttribute('data-theme');
        if (pref && state.settingsDraft) {
          state.settingsDraft.theme = pref;
          applyTheme(pref);
          initOnboardingUI(state, applyLanguage);
        }
        break;
      }
      case 'reset-app-prompt': {
        renderResetConfirm(state);
        document.querySelector('[data-action="reset-app-cancel"]')?.focus();
        break;
      }
      case 'reset-app-cancel': {
        renderResetButton(state);
        document.querySelector('[data-action="reset-app-prompt"]')?.focus();
        break;
      }
      case 'reset-app-confirm': {
        const t = state.translations[state.lang];
        resetAppStorage();
        state.selectedCanteens = ['unimensa', 'eraum'];
        state.diet = 'all';
        state.allergies = [];
        state.tariff = 'student';
        state.excludedMeats = [];
        state.favorites = getFavoritesV2();
        state.isFirstVisit = true;
        state.settingsDraft = null;
        // Nicht gespeicherte Vorschau des Farbschemas zurücknehmen
        applyTheme(getThemePreference());
        showToast(t.resetAppDoneToast, 'check_circle', { closeLabel: t.closeBtn });
        showOnboarding(true, state, modalState, applyLanguage);
        break;
      }
      case 'show-allergens': {
        const dishKey =
          actionBtn.getAttribute('data-dish-key') || actionBtn.getAttribute('data-dish-id');
        if (dishKey) {
          modalState.lastAllergensTriggerEl = actionBtn;
          showAllergens(dishKey, state, modalState);
        }
        break;
      }
      case 'close-allergens-modal': {
        closeAllergensModal(modalState);
        break;
      }
      case 'dismiss-announcement': {
        const id = actionBtn.getAttribute('data-id');
        if (id) {
          let dismissed = [];
          try {
            dismissed = JSON.parse(localStorage.getItem('kstw_dismissed_announcements') || '[]');
          } catch {
            dismissed = [];
          }
          if (!dismissed.includes(id)) {
            dismissed.push(id);
            localStorage.setItem('kstw_dismissed_announcements', JSON.stringify(dismissed));
          }
          if (state.announcementsData) {
            renderAnnouncements(state.announcementsData, state);
          }
        }
        break;
      }
      case 'retry-fetch': {
        refreshAll();
        break;
      }
      case 'toggle-extra': {
        const target = actionBtn.getAttribute('data-target');
        const count = actionBtn.getAttribute('data-count');
        const isExpanded = actionBtn.getAttribute('data-expanded') === 'true';
        const items = document.querySelectorAll(`[data-extra-item="${target}"]`);
        const t = state.translations[state.lang];

        items.forEach((el) => {
          el.classList.toggle('hidden', isExpanded);
        });

        const nextExpanded = !isExpanded;
        state.expandedExtras[target] = nextExpanded;
        actionBtn.setAttribute('data-expanded', nextExpanded ? 'true' : 'false');
        setAriaExpanded(actionBtn, nextExpanded);

        const textSpan = actionBtn.querySelector('.toggle-extra-text');
        const iconSpan = actionBtn.querySelector('.toggle-extra-icon');
        if (textSpan) {
          textSpan.textContent = nextExpanded ? t.showLess : `+ ${count} ${t.showMore}`;
        }
        if (iconSpan) {
          iconSpan.innerHTML = getIconHTML(nextExpanded ? 'expand_less' : 'expand_more');
        }
        break;
      }
      case 'request-user-location': {
        updateUserLocationDistances({ silent: false });
        break;
      }
      case 'move-canteen-order': {
        const canteenKey = actionBtn.getAttribute('data-canteen-key');
        const direction = actionBtn.getAttribute('data-dir');
        if (canteenKey && direction) {
          const draft = state.settingsDraft || state;
          const currentOrder = Array.isArray(draft.selectedCanteens) ? [...draft.selectedCanteens] : [];
          const nextOrder = moveCanteenInOrder(currentOrder, canteenKey, direction, CANTEENS);
          if (state.settingsDraft) {
            state.settingsDraft.selectedCanteens = nextOrder;
          } else {
            state.selectedCanteens = nextOrder;
            localStorage.setItem('kstw_canteens', JSON.stringify(state.selectedCanteens));
          }
          initOnboardingUI(state, applyLanguage);
        }
        break;
      }
      case 'toggle-combo-drawer': {
        const dishKey = actionBtn.getAttribute('data-dish-key');
        if (dishKey) {
          if (!state.openComboDrawers) state.openComboDrawers = {};
          state.openComboDrawers[dishKey] = !state.openComboDrawers[dishKey];
          render();
        }
        break;
      }
      case 'toggle-dish-side-combo': {
        const dishKey = actionBtn.getAttribute('data-dish-key');
        const sideClean = actionBtn.getAttribute('data-side-clean');
        if (dishKey && sideClean) {
          if (!state.dishSideCombos) state.dishSideCombos = {};
          const current = state.dishSideCombos[dishKey] || [];
          if (current.includes(sideClean)) {
            state.dishSideCombos[dishKey] = current.filter((x) => x !== sideClean);
          } else {
            state.dishSideCombos[dishKey] = [...current, sideClean];
          }
          render();
        }
        break;
      }
    }
  });

  // Search input live filtering
  document.addEventListener('input', (e) => {
    if (e.target && e.target.id === 'dish-search-input') {
      state.searchQuery = e.target.value || '';
      document.getElementById('search-clear-btn')?.classList.toggle('hidden', !state.searchQuery);
      render({ dates: true });
    }
  });

  // Canteen scope select inside #stats-modal and draft checkboxes inside #onboarding
  document.addEventListener('change', (e) => {
    if (e.target && e.target.id === 'stats-canteen-select') {
      state.statsFilterCanteen = e.target.value;
      state.statsSelectedPoint = null;
      statsUi?.renderStatsContent(state);
    } else if (e.target && e.target.classList.contains('canteen-cb')) {
      const val = e.target.value;
      const targetObj = state.settingsDraft || state;
      const currentList = Array.isArray(targetObj.selectedCanteens)
        ? [...targetObj.selectedCanteens]
        : [];
      if (e.target.checked) {
        if (!currentList.includes(val)) {
          currentList.push(val);
        }
      } else {
        const idx = currentList.indexOf(val);
        if (idx !== -1) {
          currentList.splice(idx, 1);
        }
      }
      targetObj.selectedCanteens = normalizeCanteenOrder(currentList, CANTEENS);
      initOnboardingUI(state, applyLanguage);
    } else if (e.target && e.target.classList.contains('allergen-cb') && state.settingsDraft) {
      state.settingsDraft.allergies = Array.from(
        document.querySelectorAll('.allergen-cb:checked')
      ).map((cb) => cb.value);
      initOnboardingUI(state, applyLanguage);
    } else if (e.target && e.target.classList.contains('meat-cb') && state.settingsDraft) {
      state.settingsDraft.excludedMeats = Array.from(
        document.querySelectorAll('.meat-cb:checked')
      ).map((cb) => cb.value);
    }
  });

  // Aufgeklapptes "Mehr" einer Gerichtskarte merken (toggle steigt nicht auf, daher capture)
  document.addEventListener(
    'toggle',
    (e) => {
      const key = e.target?.getAttribute?.('data-dish-more');
      if (key) state.openDishMore[key] = e.target.open;
    },
    true
  );

  // Onboarding / Settings Buttons
  document.getElementById('close-onboarding-btn')?.addEventListener('click', () => {
    cancelOnboarding(state, modalState, applyLanguage);
  });
  document.getElementById('submit-onboarding-btn')?.addEventListener('click', () => {
    const wasFirstVisit = state.isFirstVisit;
    hideOnboarding(state, modalState, () => {
      applyLanguage();
      if (state.menuData) {
        selectTargetDate(state.menuData);
      }
      renderFullApp();
      if (wasFirstVisit) {
        // Wer neu ist, braucht keine Liste der Neuerungen
        localStorage.setItem('kstw_changelog_seen', CHANGELOG_VERSION);
      } else {
        checkChangelogPrompt(state, modalState);
      }
    });
  });

  // Backdrop click dismissals
  document.getElementById('allergens-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'allergens-modal') closeAllergensModal(modalState);
  });
  document.getElementById('app-menu-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'app-menu-modal') hideAppMenu(modalState);
  });
  document.getElementById('stats-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'stats-modal') statsUi?.hideStatsModal(modalState);
  });

  // Keyboard navigation: Escape for all modals + Enter/Space for SVG chart points
  document.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target?.getAttribute?.('data-action') === 'stats-chart-point') {
      e.preventDefault();
      e.target.click();
      return;
    }

    if (e.key === 'Escape') {
      if (modalState.cleanupChangelogModal) {
        localStorage.setItem('kstw_changelog_seen', CHANGELOG_VERSION);
        modalState.cleanupChangelogModal();
        return;
      }
      if (modalState.cleanupAllergenPrompt) {
        localStorage.setItem('kstw_allergen_prompt_v1', 'true');
        modalState.cleanupAllergenPrompt();
        return;
      }
      if (modalState.cleanupUpdateModal) {
        modalState.cleanupUpdateModal();
        return;
      }
      const allergensModal = document.getElementById('allergens-modal');
      if (allergensModal && !allergensModal.classList.contains('hidden')) {
        closeAllergensModal(modalState);
        return;
      }
      const statsModal = document.getElementById('stats-modal');
      if (statsModal && !statsModal.classList.contains('hidden')) {
        statsUi?.hideStatsModal(modalState);
        return;
      }
      const appMenuModal = document.getElementById('app-menu-modal');
      if (appMenuModal && !appMenuModal.classList.contains('hidden')) {
        hideAppMenu(modalState);
        return;
      }
      const onboardingEl = document.getElementById('onboarding');
      if (onboardingEl && !onboardingEl.classList.contains('hidden') && !state.isFirstVisit) {
        cancelOnboarding(state, modalState, applyLanguage);
        return;
      }
      if (state.searchOpen && onboardingEl?.classList.contains('hidden')) {
        setSearchOpen(false);
      }
    }
  });

  // Image fallback error handler (CSP-compliant)
  document.addEventListener(
    'error',
    (e) => {
      if (
        e.target &&
        e.target.tagName === 'IMG' &&
        e.target.getAttribute('data-hide-parent-on-error') === 'true'
      ) {
        if (e.target.parentElement) {
          e.target.parentElement.style.display = 'none';
        }
      }
    },
    true
  );

  // Foreground resume & online recovery
  let lastResumeCheckMs = 0;
  const handleResumeCheck = () => {
    const now = Date.now();
    const decision = needsRefresh(state.cacheTimestamp, now, state.todayIso, lastResumeCheckMs);
    if (decision.throttled) return;
    lastResumeCheckMs = now;

    if (decision.dayChanged) {
      state.todayIso = decision.currentBerlinDay;
      state.activeDate = null;
      if (state.menuData) {
        selectTargetDate(state.menuData);
        renderFullApp();
      }
    } else if (state.menuData) {
      render();
    }
    if (decision.shouldFetchBackground) refreshAll();
  };

  // Bleibt die App über Mitternacht im Vordergrund, kommt kein Ereignis
  setInterval(() => {
    if (document.visibilityState === 'visible' && getBerlinTodayDate() !== state.todayIso) {
      handleResumeCheck();
    }
  }, 60 * 1000);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      handleResumeCheck();
    }
  });

  window.addEventListener('pageshow', (e) => {
    if (e.persisted) {
      handleResumeCheck();
    }
  });

  window.addEventListener('online', () => {
    if (state.isOffline || !state.menuData) refreshAll();
  });

  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
    if (state.settingsDraft) return;
    applyTheme(getThemePreference());
    applyLanguage();
  });
}

function removeSplash() {
  const splash = document.getElementById('app-splash');
  if (!splash) return;
  splash.classList.add('fade-out');
  setTimeout(() => splash.remove(), 150);
}

// --- INITIALIZATION ---

export function init() {
  applyLanguage();
  setupEventListeners();
  initInstallPrompt(state);
  state.notices = loadNoticesCache();

  // Load cached user coords from sessionStorage if available
  try {
    const coords = JSON.parse(sessionStorage.getItem('kstw_user_coords') || 'null');
    if (typeof coords?.lat === 'number' && typeof coords?.lon === 'number') {
      applyUserCoords(coords.lat, coords.lon);
    }
  } catch {
    // ignore sessionStorage errors
  }

  // Erstes Bild aus dem Speicher (oder Skelett), Netzabruf läuft danach im Hintergrund
  refreshAll();
  if (state.isFirstVisit) {
    showOnboarding(true, state, modalState, applyLanguage);
  }
  removeSplash();

  // Check geolocation permission state and update in background if already granted
  if (navigator.permissions?.query) {
    navigator.permissions
      .query({ name: 'geolocation' })
      .then((result) => {
        if (result && result.state === 'granted') {
          updateUserLocationDistances({ silent: true });
        }
      })
      .catch(() => {});
  }

  registerSW(state, modalState);
  initPullToRefresh(refreshAll, state);
  checkUpdatedToast(state);

  if (state.isFirstVisit) return;
  if (deepLinkSettings) {
    showOnboarding(false, state, modalState, applyLanguage);
    return;
  }
  checkChangelogPrompt(state, modalState);
  checkAllergenPrompt(state, modalState, () => {
    showOnboarding(false, state, modalState, applyLanguage);
    const detailsEl = document.getElementById('allergen-details-accordion');
    if (detailsEl) {
      detailsEl.open = true;
      setTimeout(() => detailsEl.scrollIntoView({ block: 'start' }), 200);
    }
  });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      if (document.getElementById('app-container')) init();
    });
  } else if (document.getElementById('app-container')) {
    init();
  }
}
