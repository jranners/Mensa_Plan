import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { CANTEENS } from '../data/canteens.js';
import { detectIncludedSides } from '../src/lib/dish.js';
import {
  buildArchive,
  createArchiveIndex,
  describeInterval,
  getArchiveMonths,
  getArchivePrice,
  getArchiveSummary,
  getDishTimeline,
  getMaskCanteens,
  getPriceSeries,
  getUsualInterval,
  groupByMonth,
  isExcludedFromArchive,
  isValidArchive,
  queryArchive
} from '../src/lib/archive.js';
import { assertComplete, getMonths } from '../scripts/update-archive.mjs';

const TODAY = '2026-10-14';
const UNIMENSA = CANTEENS.unimensa.ort_id;
const DEUTZ = CANTEENS['iwz-deutz'].ort_id;

function dish(name, { ort = UNIMENSA, price = 3, type = 'Heimspiel' } = {}) {
  return {
    id: `${name}-${ort}`,
    name_de: name,
    price,
    custom_fields: { ort_id: ort, menu_type: type, price_2: String(price + 2), price_3: String(price + 4) }
  };
}

const MENU = [
  { date: '2026-08-31', dishes: [dish('Linsen Dal')] },
  { date: '2026-10-05', dishes: [dish('Linsen Dal'), dish('Linsen Dal', { ort: DEUTZ }), dish('Schnitzel (11, 13)')] },
  { date: '2026-10-07', dishes: [dish('Linsen Dal', { ort: DEUTZ }), dish('Tagesrestproduktion'), dish('Reis', { price: 0.4 })] },
  { date: '2026-10-12', dishes: [] },
  { date: '2026-10-14', dishes: [dish('Schnitzel (11, 13)', { price: 3.5 })] },
  { date: '2026-10-16', dishes: [dish('Linsen Dal'), dish('Neues Curry')] }
];

const build = (menu = MENU) => buildArchive(menu, CANTEENS);
const createIndex = (live = null) => createArchiveIndex(build(), live, CANTEENS, TODAY);
const names = (rows) => rows.map((row) => row.dish.name);

describe('Archiv: Ausschlussliste', () => {
  it.each([
    '', 'tagesrestproduktion', 'extrabeilage/ salat', 'extrabeilagen/ kartoffeln', 'extra beilagen salate',
    'beilagensalat', 'beilagen salat', 'beilagen', 'salat', 'salatbuffet in selbstbedienung, je 100g',
    'salat & gemüsebuffet', 'beilagenbuffet', 'dessert', 'dessert vegan', 'dessert sammelrezeptur', 'vegan: dessert',
    'wir haben heute 2 essensausgaben!', '#dönerstag'
  ])('lässt "%s" weg', (key) => expect(isExcludedFromArchive(key)).toBe(true));

  it.each([
    'currywurst', 'krautsalat', 'nudelsalat carbonara style', 'creme dessert vanille', 'pizza salami',
    'vegane dessertbecher', 'cajun pasta beilage', '3 rindfleischköfte'
  ])('behält "%s"', (key) => expect(isExcludedFromArchive(key)).toBe(false));
});

describe('Archiv: buildArchive', () => {
  it('speichert je Gericht einen Eintrag pro Tag mit allen Mensen als Maske', () => {
    const archive = build();
    expect(archive.days).toEqual(['2026-08-31', '2026-10-05', '2026-10-07', '2026-10-14', '2026-10-16']);
    const dal = archive.dishes.find((d) => d.k === 'linsen dal');
    const uni = 1 << archive.canteens.indexOf('unimensa');
    const deutz = 1 << archive.canteens.indexOf('iwz-deutz');
    expect(dal.o).toEqual([0, uni, 1, uni | deutz, 2, deutz, 4, uni]);
    expect(dal).toMatchObject({ n: 'Linsen Dal', c: 'm', p: [3, 5, 7] });
  });

  it('lässt Sammelbegriffe, Buffets und Gerichte ohne Mensa weg', () => {
    const archive = build([{
      date: '2026-10-05',
      dishes: [dish('Tagesrestproduktion'), dish('Salatbuffet in Selbstbedienung, je 100g'), dish('Schnitzel', { ort: '99999' }), null, dish('')].filter(Boolean)
    }]);
    expect(archive.dishes).toEqual([]);
  });

  it('nimmt den letzten bekannten Preis und überschreibt ihn nicht mit 0', () => {
    const archive = build([...MENU, { date: '2026-10-20', dishes: [{ ...dish('Schnitzel (11, 13)', { price: 0 }), custom_fields: { ort_id: UNIMENSA, menu_type: 'Heimspiel' } }] }]);
    expect(archive.dishes.find((d) => d.k === 'schnitzel').p).toEqual([3.5, 5.5, 7.5]);
  });

  it('säubert Allergencodes und doppelte Anführungszeichen im Namen', () => {
    const archive = build([{ date: '2026-10-05', dishes: [dish('Hirtenpfanne 11, 17, 18, 20'), dish('Spaghetti ""Alio Olio""')] }]);
    expect(archive.dishes.map((d) => d.n)).toEqual(['Hirtenpfanne', 'Spaghetti "Alio Olio"']);
  });

  it('verarbeitet die echte Antwort in docs/rpc-sample.json', () => {
    const sample = JSON.parse(readFileSync('docs/rpc-sample.json', 'utf8'));
    const archive = build(Array.isArray(sample) ? sample : sample.days);
    expect(isValidArchive(archive)).toBe(true);
    expect(archive.dishes.length).toBeGreaterThan(20);
    expect(archive.dishes.every((d) => d.n && d.o.length >= 2 && d.o.length % 2 === 0)).toBe(true);
  });
});

describe('Archiv: Durchschnittspreise', () => {
  it('erkennt enthaltene Beilagen vor und nach der Umstellung im September 2026', () => {
    expect(detectIncludedSides({ name_de: 'Bratwurst + 1 Beilage' }, '2026-10-05')).toBe(1);
    expect(detectIncludedSides({ name_de: 'Butter Chicken mit 2 Beilagen' }, '2026-10-05')).toBe(2);
    expect(detectIncludedSides({ name_de: 'Curry inkl. 2 Beilagen' }, '2026-03-01')).toBe(2);
    expect(detectIncludedSides({ name_de: 'Blumenkohlschnitzel' }, '2026-04-15')).toBe(2);
    expect(detectIncludedSides({ name_de: 'Kartoffel-Gemüseeintopf' }, '2026-04-15')).toBe(0);
    expect(detectIncludedSides({ name_de: 'Blumenkohlschnitzel' }, '2026-10-05')).toBe(0);
    expect(detectIncludedSides({ name_de: 'Kartoffel-Gemüseeintopf' }, '2026-10-05')).toBe(0);
  });

  it('rechnet immer zwei Beilagen ein', () => {
    const { prices } = build([
      { date: '2026-08-31', dishes: [dish('Schnitzel')] },
      { date: '2026-10-05', dishes: [dish('Schnitzel'), dish('Schnitzel', { ort: DEUTZ, price: 4 }), dish('Reis', { price: 0.4 })] }
    ]);
    expect(prices).toEqual([
      { m: '2026-08', s: [null, null, 3], e: [null, null, 5], g: [null, null, 7] },
      { m: '2026-10', s: [null, null, 4.9], e: [null, null, 7.4], g: [null, null, 10] }
    ]);
    expect(getPriceSeries(prices, 'student', TODAY)[1]).toEqual({ month: '2026-10', values: [null, null, 4.9] });
    expect(getPriceSeries(prices, 'external', TODAY)[1].values[2]).toBe(10);
    expect(getPriceSeries(prices, 'student', '2026-09-30')).toHaveLength(1);
  });
});

describe('Archiv: Index aus Archiv und aktuellem Speiseplan', () => {
  it('ersetzt kommende Tage durch den Speiseplan und behält vergangene', () => {
    const live = [
      { date: '2026-10-07', dishes: [dish('Falsches Gericht')] },
      { date: '2026-10-16', dishes: [dish('Schnitzel (11, 13)')] },
      { date: '2026-10-19', dishes: [dish('Linsen Dal', { price: 3.2 })] }
    ];
    const index = createIndex(live);
    const find = (key) => index.dishes.find((d) => d.key === key);
    expect(find('falsches gericht')).toBeUndefined();
    expect(find('neues curry')).toBeUndefined();
    expect(find('linsen dal').dates.map((d) => d.date)).toEqual(['2026-08-31', '2026-10-05', '2026-10-07', '2026-10-19']);
    expect(find('linsen dal').prices[0]).toBe(3.2);
    expect(find('schnitzel').dates.map((d) => d.date)).toEqual(['2026-10-05', '2026-10-14', '2026-10-16']);
    expect(index.days).toContain('2026-10-19');
  });

  it('ordnet die Masken richtig zu, wenn das Archiv die Mensen anders sortiert', () => {
    const reordered = buildArchive(MENU, CANTEENS, ['iwz-deutz', 'unimensa']);
    const index = createArchiveIndex(reordered, [{ date: '2026-10-19', dishes: [dish('Linsen Dal', { ort: DEUTZ })] }], CANTEENS, TODAY);
    const dates = index.dishes.find((d) => d.key === 'linsen dal').dates;
    expect(getMaskCanteens(index, dates[0].mask)).toEqual(['unimensa']);
    expect(getMaskCanteens(index, dates[dates.length - 1].mask)).toEqual(['iwz-deutz']);
  });

  it('fasst zusammen, ohne kommende Tage mitzuzählen', () => {
    const index = createIndex();
    expect(getArchiveSummary(index, TODAY)).toEqual({ firstDay: '2026-08-31', days: 4, mains: 2 });
    expect(getArchiveMonths(index, TODAY)).toEqual(['2026-10', '2026-08']);
    expect(getArchiveMonths(index, '2026-09-01')).toEqual(['2026-08']);
  });
});

describe('Archiv: Termine und Liste', () => {
  const timeline = (key, { mask = -1, month = '' } = {}) => {
    const index = createIndex();
    return getDishTimeline(index.dishes.find((d) => d.key === key), mask, month, TODAY);
  };

  it('zählt Tage, nicht Mensen, und trennt vergangene von kommenden', () => {
    expect(timeline('linsen dal')).toMatchObject({ count: 3, last: '2026-10-07', next: { date: '2026-10-16' }, isNew: false });
  });

  it('zeigt bei einem Gericht von heute den Termin heute und den letzten davor', () => {
    expect(timeline('schnitzel')).toMatchObject({ count: 2, last: '2026-10-05', next: { date: TODAY } });
  });

  it('erkennt Gerichte, die es noch nie gab', () => {
    expect(timeline('neues curry')).toMatchObject({ count: 0, last: null, next: { date: '2026-10-16' }, isNew: true });
  });

  it('beschränkt die Zahl auf den Monat, den nächsten Termin nicht', () => {
    expect(timeline('linsen dal', { month: '2026-08' })).toMatchObject({ count: 1, last: '2026-08-31', next: { date: '2026-10-16' } });
  });

  it('filtert nach Mensa, Art, Monat, Suche, Ernährung und Favoriten', () => {
    const index = createIndex();
    expect(names(queryArchive(index, {}, TODAY))).toEqual(['Linsen Dal', 'Schnitzel', 'Neues Curry']);
    expect(names(queryArchive(index, { canteens: ['iwz-deutz'] }, TODAY))).toEqual(['Linsen Dal']);
    expect(queryArchive(index, { canteens: ['iwz-deutz'] }, TODAY)[0].timeline.count).toBe(2);
    expect(names(queryArchive(index, { category: 's' }, TODAY))).toEqual(['Reis']);
    expect(names(queryArchive(index, { month: '2026-08' }, TODAY))).toEqual(['Linsen Dal']);
    expect(names(queryArchive(index, { query: ' DAL linsen ' }, TODAY))).toEqual(['Linsen Dal']);
    expect(names(queryArchive(index, { favorites: ['schnitzel'] }, TODAY))).toEqual(['Schnitzel']);
    expect(queryArchive(index, { favorites: [] }, TODAY)).toEqual([]);
    expect(queryArchive(index, { diet: 'vegan' }, TODAY)).toEqual([]);
  });

  it('sortiert nach Häufigkeit, letztem Termin und Name', () => {
    const index = createIndex();
    expect(names(queryArchive(index, { sort: 'recent' }, TODAY))).toEqual(['Schnitzel', 'Linsen Dal', 'Neues Curry']);
    expect(names(queryArchive(index, { sort: 'name' }, TODAY))).toEqual(['Linsen Dal', 'Neues Curry', 'Schnitzel']);
  });

  it('findet Umlaute auch ohne Umlaut in der Eingabe', () => {
    const index = createArchiveIndex(build([{ date: '2026-10-05', dishes: [dish('Türkische Linsensuppe')] }]), null, CANTEENS, TODAY);
    expect(queryArchive(index, { query: 'turkische' }, TODAY)).toHaveLength(1);
    expect(queryArchive(index, { query: 'Türk' }, TODAY)).toHaveLength(1);
  });

  it('berechnet den üblichen Abstand als Median, erst ab vier Terminen', () => {
    expect(getUsualInterval(['2026-01-01', '2026-01-08', '2026-01-15'])).toBeNull();
    expect(getUsualInterval(['2026-01-15', '2026-01-01', '2026-01-08', '2026-06-01'])).toBe(7);
    expect(getUsualInterval(['2026-03-27', '2026-03-28', '2026-03-30', '2026-04-02', '2026-04-08'])).toBe(3);
    expect(describeInterval(1)).toEqual({ unit: 'day', count: 1 });
    expect(describeInterval(3)).toEqual({ unit: 'days', count: 3 });
    expect(describeInterval(7)).toEqual({ unit: 'week', count: 1 });
    expect(describeInterval(20)).toEqual({ unit: 'weeks', count: 3 });
  });

  it('gruppiert Termine nach Monat und wählt den Preis im Tarif', () => {
    expect(groupByMonth([{ date: '2026-10-07' }, { date: '2026-10-05' }, { date: '2026-08-31' }]).map((g) => [g.month, g.entries.length]))
      .toEqual([['2026-10', 2], ['2026-08', 1]]);
    expect(getArchivePrice([1, 2, 3], 'employee')).toBe(2);
    expect(getArchivePrice([1, 2, 3], 'external')).toBe(3);
    expect(getArchivePrice([null, 2, 3], 'student')).toBeNull();
  });
});

describe('Archiv: Skript und Datei', () => {
  it('fragt alle Monate bis zwei Wochen voraus ab', () => {
    const months = getMonths('2026-12-21');
    expect(months[0]).toEqual({ key: '2026-01', start: '2026-01-01', end: '2026-01-31' });
    expect(months[1].end).toBe('2026-02-28');
    expect(months[months.length - 1].key).toBe('2027-01');
    expect(getMonths('2026-10-14').map((m) => m.key)).toHaveLength(10);
  });

  it('bricht ab, wenn ein vergangener Monat leer ist oder Tage fehlen', () => {
    const next = build();
    const complete = [{ key: '2026-08', days: [MENU[0]] }, { key: '2026-10', days: MENU.slice(1) }];
    expect(() => assertComplete(complete, null, next, TODAY)).not.toThrow();
    expect(() => assertComplete([{ key: '2026-09', days: [] }], null, next, TODAY)).toThrow('2026-09');
    expect(() => assertComplete([{ key: '2026-10', days: [] }], null, next, TODAY)).not.toThrow();
    expect(() => assertComplete(complete, next, build(MENU.slice(1)), TODAY)).toThrow('past days');
    expect(() => assertComplete(complete, null, build([]), TODAY)).toThrow('empty');
  });

  it('liefert eine gültige, kompakte Datei ohne Sammelbegriffe', () => {
    const raw = readFileSync('data/archive.json', 'utf8');
    const archive = JSON.parse(raw);
    expect(isValidArchive(archive)).toBe(true);
    expect(raw.length).toBeLessThan(400 * 1024);
    expect(archive.dishes.filter((d) => isExcludedFromArchive(d.k))).toEqual([]);
    expect(archive.canteens.every((key) => CANTEENS[key])).toBe(true);
    expect(archive.dishes.every((d) => d.o.every((value, i) => i % 2 === 1 || archive.days[value]))).toBe(true);
    expect(isValidArchive({ days: [] })).toBe(false);
  });
});
