/**
 * Storage Keys & Scoped Reset Management for Mensa Plan PWA
 */
import { STANDARD_ALLERGENS } from '../../data/allergens.js';
import { validateWeekMenu } from './validation.js';
import { getCustomFields } from './dish.js';
import { EXCLUDABLE_MEATS } from './diet.js';
import { getThemePreference } from './theme.js';

export const CURRENT_SCHEMA_VERSION = 2;
export const SCHEMA_VERSION_KEY = 'kstw_schema_version';
export const FAVORITES_V2_KEY = 'kstw_favorites_v2';
export const TARIFF_KEY = 'kstw_tariff';
export const STATS_KEY = 'kstw_stats_v1';
export const EXCLUDED_MEATS_KEY = 'kstw_excluded_meats';
export const NOTICES_CACHE_KEY = 'kstw_notices_cache';

export const PREFERENCE_KEYS = [
  'kstw_prefs_saved',
  'kstw_lang',
  'kstw_canteens',
  'kstw_diet',
  'kstw_allergies',
  'kstw_allergen_prompt_shown',
  'kstw_updated_successfully',
  'kstw_exclude_pork',
  EXCLUDED_MEATS_KEY,
  TARIFF_KEY
];

export const CACHE_KEYS = [
  'kstw_menu_cache',
  'kstw_menu_cache_time',
  'kstw_menu_cache_schema',
  'kstw_announcements_cache',
  NOTICES_CACHE_KEY
];

export const PRESERVED_KEYS = [
  'kstw_theme',
  'kstw_favorites',
  FAVORITES_V2_KEY,
  STATS_KEY,
  SCHEMA_VERSION_KEY
];

/**
 * Migrates localStorage schema and sanitizes corrupted entries.
 * Idempotent: running repeatedly on the current schema is a safe no-op.
 *
 * @param {Storage} [storage] - Storage object (defaults to window.localStorage)
 * @returns {number} The current schema version after migration
 */
export function migrateStorage(storage = (typeof window !== 'undefined' ? window.localStorage : null)) {
  if (!storage) return CURRENT_SCHEMA_VERSION;

  const rawVersion = storage.getItem(SCHEMA_VERSION_KEY);
  const currentVersion = rawVersion ? parseInt(rawVersion, 10) : 1;

  if (currentVersion < 2) {
    // Migration v1 -> v2:
    // 1. Sanitize preferences
    try {
      const canteensRaw = storage.getItem('kstw_canteens');
      if (canteensRaw !== null) {
        const parsed = JSON.parse(canteensRaw);
        if (!Array.isArray(parsed)) {
          storage.setItem('kstw_canteens', JSON.stringify(['unimensa']));
        }
      }
    } catch {
      storage.setItem('kstw_canteens', JSON.stringify(['unimensa']));
    }

    try {
      const allergiesRaw = storage.getItem('kstw_allergies');
      if (allergiesRaw !== null) {
        const parsed = JSON.parse(allergiesRaw);
        if (!Array.isArray(parsed)) {
          storage.setItem('kstw_allergies', JSON.stringify([]));
        }
      }
    } catch {
      storage.setItem('kstw_allergies', JSON.stringify([]));
    }

    const diet = storage.getItem('kstw_diet');
    if (diet !== null && !['vegan', 'vegetarian', 'all'].includes(diet)) {
      storage.setItem('kstw_diet', 'all');
    }

    const lang = storage.getItem('kstw_lang');
    if (lang !== null && !['de', 'en'].includes(lang)) {
      storage.setItem('kstw_lang', 'de');
    }

    // 2. Validate menu cache; purge if corrupted
    try {
      const cachedMenu = storage.getItem('kstw_menu_cache');
      if (cachedMenu !== null) {
        const parsed = JSON.parse(cachedMenu);
        const validation = validateWeekMenu(parsed);
        if (!validation.valid) {
          storage.removeItem('kstw_menu_cache');
          storage.removeItem('kstw_menu_cache_time');
        }
      }
    } catch {
      storage.removeItem('kstw_menu_cache');
      storage.removeItem('kstw_menu_cache_time');
    }

    const tariff = storage.getItem(TARIFF_KEY);
    if (tariff !== null && !['student', 'employee', 'guest', 'external'].includes(tariff)) {
      storage.setItem(TARIFF_KEY, 'student');
    }

    try {
      const favsRaw = storage.getItem(FAVORITES_V2_KEY);
      if (favsRaw !== null && !Array.isArray(JSON.parse(favsRaw))) {
        storage.setItem(FAVORITES_V2_KEY, JSON.stringify([]));
      }
    } catch {
      storage.setItem(FAVORITES_V2_KEY, JSON.stringify([]));
    }

    // Mark as migrated to version 2
    storage.setItem(SCHEMA_VERSION_KEY, String(CURRENT_SCHEMA_VERSION));
  }

  // Legacy cleanup: migrate/remove 'kstw_favorites' and remove obsolete 'kstw_stats_v1'
  try {
    const legacyFavsRaw = storage.getItem('kstw_favorites');
    if (legacyFavsRaw !== null) {
      if (storage.getItem(FAVORITES_V2_KEY) === null) {
        try {
          const parsedLegacy = JSON.parse(legacyFavsRaw);
          if (Array.isArray(parsedLegacy)) {
            const validStrings = parsedLegacy.filter(item => typeof item === 'string' && item.trim().length > 0);
            storage.setItem(FAVORITES_V2_KEY, JSON.stringify(validStrings));
          }
        } catch {
          // ignore malformed legacy favorites
        }
      }
      storage.removeItem('kstw_favorites');
    }
  } catch {
    // ignore storage errors
  }

  try {
    if (storage.getItem(STATS_KEY) !== null) {
      storage.removeItem(STATS_KEY);
    }
    // Farbschema lag bis v76 unter dem falschen Schlüssel 'theme'
    const legacyTheme = storage.getItem('theme');
    if (legacyTheme !== null) {
      if (storage.getItem('kstw_theme') === null && ['light', 'dark'].includes(legacyTheme)) {
        storage.setItem('kstw_theme', legacyTheme);
      }
      storage.removeItem('theme');
    }
    // "Kein Schweinefleisch" ist in "Ich esse nicht" aufgegangen
    const legacyPork = storage.getItem('kstw_exclude_pork');
    if (legacyPork !== null) {
      if (legacyPork === 'true' && storage.getItem(EXCLUDED_MEATS_KEY) === null) {
        storage.setItem(EXCLUDED_MEATS_KEY, JSON.stringify(['S']));
      }
      storage.removeItem('kstw_exclude_pork');
    }
  } catch {
    // ignore storage errors
  }

  return CURRENT_SCHEMA_VERSION;
}

const DISH_KEYS = [
  'id',
  'name_de',
  'name_en',
  'price',
  'price_student',
  'image_url',
  'image_thumbnail_url',
  'description_de',
  'description_en',
  'menu_group_name'
];

const FIELD_KEYS = [
  'food_icon',
  'price_2',
  'price_3',
  'price_4',
  'location',
  'ort_id',
  'menu_type',
  'dish_ger_1',
  'dish_ger_2',
  'dish_ger_3',
  'dish_ger_4',
  'dish_ger_5',
  'dish_1_eng',
  'dish_2_eng',
  'dish_3_eng',
  'dish_4_eng',
  'dish_5_eng',
  'allergens_numbers',
  'dish_info',
  'CUSTOM_DPNAME',
  'preis_gramm'
];

function compactAllergenNames(text) {
  // Amtliche Standardcodes stehen in data/allergens.js, nur unbekannte Codes brauchen ihren Text
  return text
    .split(/,\s*(?=[0-9]{1,2}[a-z]{0,3}\s*=)/i)
    .filter((part) => !STANDARD_ALLERGENS[part.split('=')[0].trim().toLowerCase()])
    .join(', ');
}

function compactFields(dish) {
  const cf = getCustomFields(dish);
  const fields = {};
  for (const key of FIELD_KEYS) {
    if (cf[key]) fields[key] = cf[key];
  }
  // Diese Felder werden nur auf bestimmte Werte geprüft
  if (cf.artikel_id === '10069') fields.artikel_id = cf.artikel_id;
  if (/buffet/i.test(cf.hinweise || '')) fields.hinweise = cf.hinweise;
  const names = compactAllergenNames(cf.allergens_names || '');
  if (names) fields.allergens_names = names;
  return fields;
}

function compactScreens(screens) {
  const seen = new Set();
  const result = [];
  for (const screen of screens) {
    if (!screen) continue;
    const entry = {};
    const location = screen.location || screen.name;
    if (location) entry.location = location;
    if (screen.screen_group_name) entry.screen_group_name = screen.screen_group_name;
    const key = `${entry.location}|${entry.screen_group_name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(entry);
  }
  return result;
}

/**
 * Behält nur die Felder, die die App liest. Bei allen Gerichten müssen die lib-Funktionen vor und nach
 * dem Kompaktieren dasselbe liefern (tests/menu-cache.test.js). Wer ein neues Feld liest, ergänzt es hier.
 *
 * @param {Array} data
 * @returns {Array}
 */
export function compactMenuPayload(data) {
  if (!Array.isArray(data)) return [];
  return data
    .filter((day) => day && typeof day === 'object')
    .map((day) => ({
      date: day.date,
      dishes: (Array.isArray(day.dishes) ? day.dishes : [])
        .filter((dish) => dish && typeof dish === 'object')
        .map((dish) => {
          const compact = {};
          for (const key of DISH_KEYS) {
            if (dish[key] != null && dish[key] !== '') compact[key] = dish[key];
          }
          if (typeof dish.name_de === 'string') compact.name_de = dish.name_de;
          if (dish.is_available === false) compact.is_available = false;
          if (dish.category && typeof dish.category === 'object') {
            compact.category = { name_de: dish.category.name_de, name_en: dish.category.name_en };
          }
          if (Array.isArray(dish.screens) && dish.screens.length > 0) {
            compact.screens = compactScreens(dish.screens);
          }
          compact.custom_fields = compactFields(dish);
          return compact;
        })
    }));
}

/**
 * Abgewählte Fleischarten aus dem Speicher.
 *
 * @param {Storage} [storage]
 * @returns {string[]}
 */
export function getExcludedMeats(storage = (typeof window !== 'undefined' ? window.localStorage : null)) {
  try {
    const parsed = JSON.parse(storage?.getItem(EXCLUDED_MEATS_KEY) || '[]');
    return Array.isArray(parsed) ? EXCLUDABLE_MEATS.filter((code) => parsed.includes(code)) : [];
  } catch {
    return [];
  }
}

/**
 * Resets application preferences and cached menus while preserving
 * user theme and favorite dishes.
 *
 * @param {Storage} [storage] - Storage object (defaults to window.localStorage)
 * @returns {string[]} List of keys that were removed
 */
export function resetAppStorage(storage = (typeof window !== 'undefined' ? window.localStorage : null)) {
  if (!storage) return [];
  const keysToRemove = [...PREFERENCE_KEYS, ...CACHE_KEYS];
  const removed = [];
  for (const key of keysToRemove) {
    try {
      if (storage.getItem(key) !== null) {
        storage.removeItem(key);
        removed.push(key);
      }
    } catch {
      // ignore storage access errors
    }
  }
  return removed;
}

/**
 * Creates an isolated settings draft object from current application state.
 *
 * @param {object} state
 * @returns {object}
 */
export function createSettingsDraft(state) {
  const lang = state.lang || state.language || 'de';
  return {
    lang,
    language: lang,
    selectedCanteens: Array.isArray(state.selectedCanteens) ? [...state.selectedCanteens] : ['unimensa'],
    diet: state.diet || 'all',
    allergies: Array.isArray(state.allergies) ? [...state.allergies] : [],
    tariff: state.tariff || 'student',
    excludedMeats: Array.isArray(state.excludedMeats) ? [...state.excludedMeats] : [],
    theme: getThemePreference()
  };
}

/**
 * Retrieves the list of favorite dish names from storage.
 * @param {Storage} [storage]
 * @returns {string[]}
 */
export function getFavoritesV2(storage = (typeof window !== 'undefined' ? window.localStorage : null)) {
  if (!storage) return [];
  try {
    const raw = storage.getItem(FAVORITES_V2_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

/**
 * Toggles a normalized dish name in favorites storage.
 * @param {string} cleanName
 * @param {Storage} [storage]
 * @returns {boolean} true if added, false if removed
 */
export function toggleFavoriteV2(cleanName, storage = (typeof window !== 'undefined' ? window.localStorage : null)) {
  if (!storage || !cleanName) return false;
  const favs = getFavoritesV2(storage);
  const idx = favs.indexOf(cleanName);
  let added = false;
  if (idx === -1) {
    favs.push(cleanName);
    added = true;
  } else {
    favs.splice(idx, 1);
    added = false;
  }
  try {
    storage.setItem(FAVORITES_V2_KEY, JSON.stringify(favs));
  } catch {
    // ignore
  }
  return added;
}

/**
 * Checks whether a normalized dish name is favorited.
 * @param {string} cleanName
 * @param {Storage} [storage]
 * @returns {boolean}
 */
export function isFavoriteV2(cleanName, storage = (typeof window !== 'undefined' ? window.localStorage : null)) {
  if (!storage || !cleanName) return false;
  return getFavoritesV2(storage).includes(cleanName);
}

/**
 * Retrieves selected pricing tariff ('student', 'employee', 'guest', 'external').
 * @param {Storage} [storage]
 * @returns {'student'|'employee'|'guest'|'external'}
 */
export function getTariff(storage = (typeof window !== 'undefined' ? window.localStorage : null)) {
  if (!storage) return 'student';
  const t = storage.getItem(TARIFF_KEY);
  return ['student', 'employee', 'guest', 'external'].includes(t) ? t : 'student';
}

/**
 * Persists selected pricing tariff.
 * @param {string} tariff
 * @param {Storage} [storage]
 */
export function setTariff(tariff, storage = (typeof window !== 'undefined' ? window.localStorage : null)) {
  if (!storage) return;
  const valid = ['student', 'employee', 'guest', 'external'].includes(tariff) ? tariff : 'student';
  try {
    storage.setItem(TARIFF_KEY, valid);
  } catch {
    // ignore
  }
}
