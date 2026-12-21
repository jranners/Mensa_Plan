import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { CANTEENS } from '../data/canteens.js';
import { compactMenuPayload } from '../src/lib/storage.js';
import { validateWeekMenu } from '../src/lib/validation.js';
import { getCanteenKeyFromDish } from '../src/lib/canteen-match.js';
import { evaluateDishAllergies, getDishAllergens, ALLERGEN_GROUPS } from '../src/lib/allergens.js';
import { getDishDietType, getDishMeatIcons, getDishExtraLabels, dishContainsPork } from '../src/lib/diet.js';
import {
  classifyDish,
  cleanDishNameForFavorite,
  detectIncludedSides,
  extractDishCounter,
  getBrandAndSubTag,
  getBuffetPricePer100g,
  getDishComponentsList,
  getDishDisplayName,
  getDishLineKey,
  getDishPrice,
  isBuffetDish,
  parseDishServingTime
} from '../src/lib/dish.js';

const sample = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../docs/rpc-sample.json'), 'utf8'));

function describeDish(dish, date) {
  const diet = getDishDietType(dish);
  const species = getDishMeatIcons(dish).map((s) => s.code);
  const { brandKey, brandName, subTag } = getBrandAndSubTag(dish, {});
  return {
    id: dish.id,
    section: classifyDish(dish),
    favorite: cleanDishNameForFavorite(dish),
    names: ['de', 'en'].map((lang) => {
      const name = getDishDisplayName(dish, lang);
      return [name, getDishComponentsList(dish, name, lang)];
    }),
    prices: ['student', 'employee', 'guest', 'external'].map((tariff) => getDishPrice(dish, tariff)),
    buffet: [isBuffetDish(dish), getBuffetPricePer100g(dish, 'student')],
    diet,
    species,
    extras: getDishExtraLabels(dish).map((l) => l.code),
    pork: dishContainsPork(dish),
    line: getDishLineKey(dish, diet, species),
    brand: [brandKey, brandName, subTag],
    allergens: getDishAllergens(dish),
    allergies: evaluateDishAllergies(dish, Object.keys(ALLERGEN_GROUPS)),
    time: parseDishServingTime(dish),
    includedSides: detectIncludedSides(dish, date),
    canteens: Object.entries(CANTEENS).map(([key, canteen]) => [
      key,
      Boolean(getCanteenKeyFromDish(dish, key, canteen)),
      extractDishCounter(dish, key)
    ])
  };
}

describe('Kompakter Menü-Cache (docs/rpc-sample.json)', () => {
  const compact = JSON.parse(JSON.stringify(compactMenuPayload(sample)));

  it('liefert für jedes Gericht dieselben Ergebnisse wie die Rohdaten', () => {
    expect(validateWeekMenu(compact).valid).toBe(true);
    expect(compact.map((d) => [d.date, d.dishes.length])).toEqual(sample.map((d) => [d.date, d.dishes.length]));
    sample.forEach((day, d) => {
      day.dishes.forEach((dish, i) => {
        expect(describeDish(compact[d].dishes[i], day.date)).toEqual(describeDish(dish, day.date));
      });
    });
  });

  it('ist höchstens halb so groß wie die Rohdaten und ändert sich beim zweiten Durchlauf nicht', () => {
    expect(JSON.stringify(compact).length).toBeLessThan(JSON.stringify(sample).length / 2);
    expect(compactMenuPayload(compact)).toEqual(compact);
  });
});
