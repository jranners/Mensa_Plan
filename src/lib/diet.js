import { getCustomFields } from './dish.js';

// Amtliche Legende des KStW
const MEAT_SPECIES_MAP = {
  S: { code: 'S', key: 'speciesPork', labelDe: 'Schwein', labelEn: 'Pork' },
  R: { code: 'R', key: 'speciesBeef', labelDe: 'Rind', labelEn: 'Beef' },
  L: { code: 'L', key: 'speciesLamb', labelDe: 'Lamm', labelEn: 'Lamb' },
  G: { code: 'G', key: 'speciesPoultry', labelDe: 'Geflügel', labelEn: 'Poultry' },
  W: { code: 'W', key: 'speciesGame', labelDe: 'Wild', labelEn: 'Game' },
  F: { code: 'F', key: 'speciesFish', labelDe: 'Fisch', labelEn: 'Fish' },
  NL: { code: 'NL', key: 'speciesNeuland', labelDe: 'Neuland', labelEn: 'Neuland' }
};

// Zusatzkennzeichen ohne Bezug zur Ernährungsweise
const EXTRA_LABEL_MAP = {
  A: { code: 'A', key: 'labelAlcohol', labelDe: 'mit Alkohol', labelEn: 'contains alcohol' },
  RK: { code: 'RK', key: 'labelKnolle', labelDe: 'Rettet die Knolle', labelEn: 'Rettet die Knolle' }
};
const NEUTRAL_TOKENS = new Set(['D', 'A', 'RK']);

/** Arten, die sich in den Einstellungen unter "Ich esse nicht" abwählen lassen. */
export const EXCLUDABLE_MEATS = ['S', 'R', 'G', 'F'];

function getIconTokens(dish) {
  return (getCustomFields(dish).food_icon || '')
    .split(/[,/]/)
    .map((t) => t.trim().toUpperCase())
    .filter(Boolean);
}

/**
 * Determines the dietary type of a dish: "vegan", "vegetarian", or "all".
 * Robust against casing (e.g. "vgn", "VGN"), lists separated by "," or "/",
 * and handles "V" for vegetarian. Eine Tierart schlägt jede vegane/vegetarische Angabe.
 *
 * @param {object} dish
 * @returns {'vegan'|'vegetarian'|'all'}
 */
export function getDishDietType(dish) {
  if (!dish) return 'all';

  const cf = getCustomFields(dish);
  const tokens = getIconTokens(dish);

  // Check food_icon tokens
  if (tokens.some(t => MEAT_SPECIES_MAP[t])) {
    return 'all';
  }
  if (tokens.some(t => t === 'VGT' || t === 'V')) {
    return 'vegetarian';
  }
  if (tokens.includes('VGN') && tokens.every(t => t === 'VGN' || NEUTRAL_TOKENS.has(t))) {
    return 'vegan';
  }

  // Check dish names (DE and EN) for explicit markers before generic menu_type line
  const names = [dish.name_de || '', dish.name_en || '', cf.CUSTOM_DPNAME || '']
    .map(n => n.toLowerCase());

  for (const name of names) {
    if (name.includes('(vegetarisch)') || /\bvegetarisch\b/i.test(name)) {
      return 'vegetarian';
    }
    if (name.includes('(vegan)') || /\bvegan\b/i.test(name)) {
      return 'vegan';
    }
  }

  // Check menu_type (check 'vegetarisch' before 'vegan' so 'vegan/vegetarisch' resolves to 'vegetarian')
  const rawMenuType = (cf.menu_type || '').toLowerCase();
  if (rawMenuType.includes('vegetarisch')) {
    return 'vegetarian';
  }
  if (rawMenuType.includes('vegan')) {
    return 'vegan';
  }

  return 'all';
}

/**
 * Parses custom_fields.food_icon tokens and returns matched meat/fish/welfare species descriptors.
 *
 * @param {object} dish
 * @returns {Array<{ code: string, key: string, labelDe: string, labelEn: string }>}
 */
export function getDishMeatIcons(dish) {
  return pickLabels(dish, MEAT_SPECIES_MAP);
}

/**
 * Zusatzkennzeichen eines Gerichts (Alkohol, "Rettet die Knolle"), keine Tierarten.
 *
 * @param {object} dish
 * @returns {Array<{ code: string, key: string, labelDe: string, labelEn: string }>}
 */
export function getDishExtraLabels(dish) {
  return pickLabels(dish, EXTRA_LABEL_MAP);
}

function pickLabels(dish, map) {
  if (!dish || typeof dish !== 'object') return [];
  return [...new Set(getIconTokens(dish))].filter((t) => map[t]).map((t) => ({ ...map[t] }));
}

/**
 * Checks whether a dish contains pork based on food_icon ('S'), allergen code ('28'),
 * or name/component keywords (unless negated like 'ohne schwein' or 'vegan').
 *
 * @param {object} dish
 * @returns {boolean}
 */
export function dishContainsPork(dish) {
  if (!dish || typeof dish !== 'object') return false;

  if (getDishMeatIcons(dish).some(m => m.code === 'S')) {
    return true;
  }

  const cf = getCustomFields(dish);
  const allergenTokens = (cf.allergens_numbers || '')
    .split(',')
    .map(c => c.trim().toLowerCase())
    .filter(Boolean);
  if (allergenTokens.includes('28')) {
    return true;
  }

  if (getDishDietType(dish) === 'vegan') {
    return false;
  }

  const textParts = [
    dish.name_de || '',
    dish.name_en || '',
    cf.CUSTOM_DPNAME || '',
    dish.description_de || '',
    dish.description_en || '',
    cf.dish_ger_1 || '',
    cf.dish_ger_2 || '',
    cf.dish_ger_3 || '',
    cf.dish_ger_4 || '',
    cf.dish_ger_5 || ''
  ].join(' ');

  if (/\b(?:ohne\s+(?:schwein\w*|speck\w*|schinken\w*|bacon)|vegan\w*)\b/i.test(textParts)) {
    return false;
  }

  return /\b(?:schwein\w*|speck\w*|schinken\w*|bacon|chorizo)\b/i.test(textParts);
}

/**
 * Prüft, ob ein Gericht eine der abgewählten Arten enthält. Schwein wird streng geprüft
 * (Kennzeichen, Code 28, Namen), die übrigen Arten über das amtliche Kennzeichen.
 *
 * @param {object} dish
 * @param {string[]} [excludedMeats=[]] - Codes aus EXCLUDABLE_MEATS
 * @returns {boolean}
 */
export function dishContainsExcludedMeat(dish, excludedMeats = []) {
  if (!dish || !Array.isArray(excludedMeats) || excludedMeats.length === 0) return false;
  if (excludedMeats.includes('S') && dishContainsPork(dish)) return true;
  return getDishMeatIcons(dish).some((m) => excludedMeats.includes(m.code));
}
