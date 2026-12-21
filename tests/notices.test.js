import { describe, it, expect } from 'vitest';
import { NOTICE_MAX_LENGTH, sanitizeNotices, getNoticesForCanteen } from '../src/lib/notices.js';
import { CANTEENS } from '../data/canteens.js';

const canteen = { notice_groups: ['Mensa Zülpicher Straße', 'Kaffeebar'] };

describe('Meldungen der Mensen', () => {
  it('liefert Tagesnotizen vor Regeln und vergleicht Gruppennamen ohne ß/ss und Groß/Klein', () => {
    const notices = sanitizeNotices({
      rules: [{ screen_group_name: 'MENSA ZÜLPICHER STRASSE', note_de: 'Regel', valid_from: '2026-12-01', valid_until: '2026-12-31' }],
      notes: [{ screen_group_name: 'Mensa Zülpicher Straße', note_de: 'Notiz', note_en: 'Note', note_date: '2026-12-17' }]
    });
    expect(getNoticesForCanteen(notices, canteen, '2026-12-17', 'de')).toEqual(['Notiz']);
    expect(getNoticesForCanteen(notices, canteen, '2026-12-17', 'en')).toEqual(['Note']);
    expect(getNoticesForCanteen(notices, canteen, '2026-12-18', 'de')).toEqual(['Regel']);
    // Ohne englischen Text gilt der deutsche
    expect(getNoticesForCanteen(notices, canteen, '2026-12-18', 'en')).toEqual(['Regel']);
  });

  it('beachtet Zeitraum, Wochentage und inaktive Regeln', () => {
    const rule = (extra) => ({ screen_group_name: 'Mensa Zülpicher Straße', note_de: 'X', ...extra });
    const at = (extra, date) => getNoticesForCanteen(sanitizeNotices({ rules: [rule(extra)] }), canteen, date);
    expect(at({ valid_until: '2026-12-16' }, '2026-12-17')).toEqual([]);
    expect(at({ valid_from: '2026-12-18' }, '2026-12-17')).toEqual([]);
    expect(at({ weekdays: [5] }, '2026-12-18')).toEqual(['X']);
    expect(at({ weekdays: [5] }, '2026-12-17')).toEqual([]);
    expect(at({ weekdays: [] }, '2026-12-17')).toEqual(['X']);
    expect(at({ is_active: false }, '2026-12-17')).toEqual([]);
  });

  it('nennt bei Nebengruppen den Namen und fasst gleiche Texte zusammen', () => {
    const notices = sanitizeNotices({
      rules: [
        { screen_group_name: 'Kaffeebar', note_de: 'Zu' },
        { screen_group_name: 'Mensa Zülpicher Straße', note_de: 'Offen' },
        { screen_group_name: 'Mensa Zülpicher Straße', note_de: 'Offen' }
      ]
    });
    expect(getNoticesForCanteen(notices, canteen, '2026-12-17')).toEqual(['Offen', 'Kaffeebar: Zu']);
  });

  it('zeigt eine Meldung nur einmal, wenn Haupt- und Nebengruppe denselben Text haben', () => {
    const notices = sanitizeNotices({
      rules: [
        { screen_group_name: 'Mensa Deutz', note_de: 'Geschlossen' },
        { screen_group_name: 'Bistro Deutz', note_de: 'Geschlossen' }
      ]
    });
    expect(getNoticesForCanteen(notices, CANTEENS['iwz-deutz'], '2026-12-17')).toEqual(['Geschlossen']);
  });

  it('verwirft Unbrauchbares, kürzt lange Texte und liest die eigene Cache-Form', () => {
    expect(sanitizeNotices(null)).toEqual({ rules: [], notes: [] });
    expect(sanitizeNotices({ rules: 'x', notes: [null, 5, { note_de: 'ohne Gruppe', note_date: '2026-12-17' }] })).toEqual({ rules: [], notes: [] });

    const first = sanitizeNotices({ rules: [{ screen_group_name: 'Kaffeebar', note_de: 'a'.repeat(900) }] });
    expect(first.rules[0].de.length).toBe(NOTICE_MAX_LENGTH);
    expect(sanitizeNotices(JSON.parse(JSON.stringify(first)))).toEqual(first);
  });

  it('kennt für jede Mensa mindestens eine Gruppe', () => {
    for (const [key, entry] of Object.entries(CANTEENS)) {
      expect(entry.notice_groups?.length, key).toBeGreaterThan(0);
    }
  });
});
