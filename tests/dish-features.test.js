import { describe, it, expect } from 'vitest';
import {
  cleanDishNameForFavorite,
  parsePrice,
  getDishPrice,
  formatPrice,
  isBuffetDish,
  getBuffetPricePer100g,
  calculateBuffetPrice,
  getBrandAndSubTag
} from '../src/lib/dish.js';
import { TRANSLATIONS } from '../data/translations.js';
import {
  dishMatchesSearchAndQuickFilters,
  hasMatchingFavoriteOnDay
} from '../src/lib/filters.js';
import {
  getFavoritesV2,
  toggleFavoriteV2,
  isFavoriteV2,
  getTariff,
  setTariff,
  resetAppStorage,
  FAVORITES_V2_KEY
} from '../src/lib/storage.js';

describe('Dish Features (Favorites, Tariffs, Buffet, Quick Filters)', () => {
  describe('cleanDishNameForFavorite', () => {
    it('normalizes dish names by stripping allergens, markers, ERP suffixes and lowercasing', () => {
      expect(cleanDishNameForFavorite({ name_de: 'Spaghetti Bolognese (13, 20)' })).toBe('spaghetti bolognese');
      expect(cleanDishNameForFavorite({ name_de: 'Pommes Frites [TK]' })).toBe('pommes frites');
      expect(cleanDishNameForFavorite({ name_de: 'Pommes Frites 8 mm frisch Vegan' })).toBe('pommes frites');
      expect(cleanDishNameForFavorite({ name_de: 'Kartoffelspalten 1 / 4 Schnitt frisch' })).toBe('kartoffelspalten');
      expect(cleanDishNameForFavorite({ name_de: 'Milchreis Eigenproduktion Standard' })).toBe('milchreis');
      expect(cleanDishNameForFavorite({ name_de: 'Veganes Chili (Eigenproduktion) [Vegan]' })).toBe('veganes chili');
      expect(cleanDishNameForFavorite({ name_de: 'Currywurst (2, 3, 20) mit Pommes' })).toBe('currywurst mit pommes');
      expect(cleanDishNameForFavorite('  Gemüsepfanne   (17, 18)  ')).toBe('gemüsepfanne');
    });

    it('returns empty string for falsy input', () => {
      expect(cleanDishNameForFavorite(null)).toBe('');
      expect(cleanDishNameForFavorite(undefined)).toBe('');
      expect(cleanDishNameForFavorite({})).toBe('');
    });
  });

  describe('getBrandAndSubTag', () => {
    it('nennt den Zusatz einer Menülinie als Wort und lässt bloße Nummern weg', () => {
      const dish = (menuType) => ({ name_de: 'Suppe', custom_fields: [{ field_id: 'menu_type', value: menuType }] });
      expect(getBrandAndSubTag(dish('QUERBEET SOZIAL'), TRANSLATIONS.de).subTag).toBe('Sozialgericht');
      expect(getBrandAndSubTag(dish('QUERBEET 1'), TRANSLATIONS.de).subTag).toBe('');
    });
  });

  describe('parsePrice and formatPrice', () => {
    it('parses comma and dot decimal strings and numbers', () => {
      expect(parsePrice('1,10')).toBe(1.10);
      expect(parsePrice('1.07')).toBe(1.07);
      expect(parsePrice(2.5)).toBe(2.5);
      expect(parsePrice('invalid')).toBeNull();
      expect(parsePrice(null)).toBeNull();
    });

    it('formats price as localized Euro string', () => {
      expect(formatPrice(1.1)).toBe('1,10 €');
      expect(formatPrice(0.55)).toBe('0,55 €');
      expect(formatPrice(null)).toBe('');
    });
  });

  describe('Tariff Pricing (Student, Employee, Guest, External)', () => {
    const mockDish = {
      price: 2.80,
      custom_fields: [
        { field_id: 'price_2', value: '3,50' },
        { field_id: 'price_3', value: '4.20' },
        { field_id: 'price_4', value: '0,00' }
      ]
    };

    it('returns student price by default', () => {
      expect(getDishPrice(mockDish, 'student')).toBe(2.80);
      expect(formatPrice(getDishPrice(mockDish, 'student'))).toBe('2,80 €');
    });

    it('returns employee price for employee tariff', () => {
      expect(getDishPrice(mockDish, 'employee')).toBe(3.50);
      expect(formatPrice(getDishPrice(mockDish, 'employee'))).toBe('3,50 €');
    });

    it('returns guest price for guest tariff', () => {
      expect(getDishPrice(mockDish, 'guest')).toBe(4.20);
      expect(formatPrice(getDishPrice(mockDish, 'guest'))).toBe('4,20 €');
    });

    it('falls back to guest price when price_4 is 0,00 (not offered for external)', () => {
      expect(getDishPrice(mockDish, 'external')).toBe(4.20);
    });

    it('uses price_4 when positive external price exists', () => {
      const dishWithExt = {
        price: 2.80,
        custom_fields: [
          { field_id: 'price_3', value: '4.20' },
          { field_id: 'price_4', value: '5,00' }
        ]
      };
      expect(getDishPrice(dishWithExt, 'external')).toBe(5.00);
    });
  });

  describe('Buffet Price Calculator', () => {
    const buffetDish = {
      name_de: 'Salatbuffet',
      price: 1.10,
      custom_fields: [{ field_id: 'preis_gramm', value: '100' }]
    };

    it('detects buffet dish correctly', () => {
      expect(isBuffetDish(buffetDish)).toBe(true);
      expect(isBuffetDish({ name_de: 'Schnitzel Wiener Art' })).toBe(false);
    });

    it('calculates buffet price based on weight in grams', () => {
      const p100 = getBuffetPricePer100g(buffetDish);
      expect(p100).toBe(1.10);
      expect(calculateBuffetPrice(p100, 100)).toBe(1.10);
      expect(calculateBuffetPrice(p100, 250)).toBe(2.75);
      expect(calculateBuffetPrice(p100, 333)).toBe(3.66);
      expect(calculateBuffetPrice(p100, 0)).toBe(0);
    });

    it('erfindet keinen Buffetpreis, wenn die Schnittstelle keinen liefert', () => {
      expect(getBuffetPricePer100g({ ...buffetDish, price: undefined })).toBeNull();
      expect(getBuffetPricePer100g({ ...buffetDish, price: 0 })).toBeNull();
    });
  });

  describe('Storage Favorites V2 and Tariff', () => {
    function createMockStorage() {
      const store = {};
      return {
        getItem: (k) => store[k] ?? null,
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; }
      };
    }

    it('manages favorites by clean name', () => {
      const storage = createMockStorage();
      expect(getFavoritesV2(storage)).toEqual([]);
      expect(isFavoriteV2('pasta pesto', storage)).toBe(false);

      const added = toggleFavoriteV2('pasta pesto', storage);
      expect(added).toBe(true);
      expect(isFavoriteV2('pasta pesto', storage)).toBe(true);
      expect(getFavoritesV2(storage)).toEqual(['pasta pesto']);

      const removed = toggleFavoriteV2('pasta pesto', storage);
      expect(removed).toBe(false);
      expect(isFavoriteV2('pasta pesto', storage)).toBe(false);
      expect(getFavoritesV2(storage)).toEqual([]);
    });

    it('preserves favorites when resetAppStorage is executed', () => {
      const storage = createMockStorage();
      storage.setItem(FAVORITES_V2_KEY, JSON.stringify(['chili sin carne']));
      storage.setItem('kstw_diet', 'vegan');

      resetAppStorage(storage);
      expect(storage.getItem('kstw_diet')).toBeNull();
      expect(storage.getItem(FAVORITES_V2_KEY)).toBe(JSON.stringify(['chili sin carne']));
    });

    it('persists and validates tariff selection', () => {
      const storage = createMockStorage();
      expect(getTariff(storage)).toBe('student');

      setTariff('employee', storage);
      expect(getTariff(storage)).toBe('employee');

      setTariff('invalid_tariff', storage);
      expect(getTariff(storage)).toBe('student');
    });
  });

  describe('Search and Quick Filters (src/lib/filters.js)', () => {
    const veganMain = {
      name_de: 'No Butter Chicken',
      description_de: 'Mit Basmatireis',
      price: 2.45,
      custom_fields: [
        { field_id: 'food_icon', value: 'VGN' },
        { field_id: 'ort_id', value: '201' }
      ]
    };

    const porkMain = {
      name_de: 'Schweineschnitzel Wiener Art',
      price: 3.90,
      custom_fields: [
        { field_id: 'food_icon', value: 'S' },
        { field_id: 'ort_id', value: '201' }
      ]
    };

    const dessertDish = {
      name_de: 'Schokopudding',
      price: 0.80,
      category: { name_de: 'Dessert' },
      custom_fields: [{ field_id: 'ort_id', value: '201' }]
    };

    it('evaluates quick filters (under250, excludedMeats, favoritesOnly, diet) and search query', () => {
      expect(dishMatchesSearchAndQuickFilters(veganMain, {
        under250: true,
        excludedMeats: ['S'],
        searchQuery: 'butter'
      })).toBe(true);

      expect(dishMatchesSearchAndQuickFilters(porkMain, {
        under250: true
      })).toBe(false);

      // Fehlender Preis (0) ist kein günstiger Preis
      expect(dishMatchesSearchAndQuickFilters({ ...veganMain, price: 0 }, {
        under250: true
      })).toBe(false);

      expect(dishMatchesSearchAndQuickFilters(porkMain, {
        excludedMeats: ['S']
      })).toBe(false);

      expect(dishMatchesSearchAndQuickFilters(dessertDish, {
        diet: 'vegan'
      })).toBe(false);

      expect(dishMatchesSearchAndQuickFilters(veganMain, {
        favoritesOnly: true,
        favorites: ['no butter chicken']
      })).toBe(true);

      expect(dishMatchesSearchAndQuickFilters(veganMain, {
        favoritesOnly: true,
        favorites: ['spaghetti bolognese']
      })).toBe(false);
    });

    it('detects matching favorites on a day scoped to canteen and diet', () => {
      const day = { date: '2026-10-05', dishes: [veganMain, porkMain] };
      expect(hasMatchingFavoriteOnDay(day, {
        favorites: ['no butter chicken'],
        selectedCanteens: ['unimensa'],
        diet: 'vegan'
      })).toBe(true);

      expect(hasMatchingFavoriteOnDay(day, {
        favorites: ['schweineschnitzel wiener art'],
        selectedCanteens: ['unimensa'],
        diet: 'vegan'
      })).toBe(false);
    });
  });
});

