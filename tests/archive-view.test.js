import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { CANTEENS } from '../data/canteens.js';
import { TRANSLATIONS } from '../data/translations.js';

const TODAY = '2026-10-14';

function createElement() {
  const classes = new Set(['hidden']);
  return {
    innerHTML: '',
    textContent: '',
    clientWidth: 358,
    style: {},
    listeners: {},
    classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c) },
    addEventListener(type, fn) { this.listeners[type] = fn; },
    removeEventListener() {},
    setAttribute() {},
    removeAttribute() {},
    querySelectorAll: () => [],
    contains: () => false,
    focus() {}
  };
}

function click(modal, attributes) {
  const btn = { getAttribute: (name) => attributes[name] ?? null, setAttribute() {} };
  modal.listeners.click({ target: { closest: () => btn } });
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('Archiv-Ansicht', () => {
  let elements;
  let ui;
  let state;
  const modalState = {};
  const get = (id) => elements[id];

  const archive = {
    v: 1,
    days: ['2026-10-05', '2026-10-06', '2026-10-15'],
    canteens: ['unimensa'],
    dishes: [
      { n: '<img src=x onerror=alert(1)>', k: 'böse', c: 'm', t: 'x', p: [3, 5, 7], o: [0, 1, 1, 1, 2, 1] },
      ...Array.from({ length: 60 }, (_, i) => ({ n: `Gericht ${i}`, k: `gericht ${i}`, c: 'm', t: 'v', p: [2, 3, 4], o: [0, 1] }))
    ],
    prices: [
      { m: '2026-09', s: [3, 3.1, 4], e: [5, 5, 6], g: [7, 7, 8] },
      { m: '2026-10', s: [3.2, null, 4.2], e: [5, 5, 6], g: [7, 7, 8] }
    ]
  };

  beforeEach(async () => {
    vi.resetModules();
    elements = {};
    for (const id of ['archive-view', 'archive-tabs', 'archive-body', 'archive-count', 'archive-list', 'archive-more', 'archive-chart-box', 'archive-chart-readout', 'archive-chart-cursor', 'menu-btn', 'app-container', 'tray-bar-container']) {
      elements[id] = createElement();
    }
    vi.stubGlobal('CSS', { escape: (s) => s });
    vi.stubGlobal('document', {
      getElementById: (id) => elements[id] || null,
      querySelector: () => null,
      querySelectorAll: () => [],
      body: { style: {} },
      activeElement: null
    });
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => structuredClone(archive) })));
    state = {
      lang: 'de', translations: TRANSLATIONS, todayIso: TODAY, tariff: 'student', diet: 'all',
      favorites: [], selectedCanteens: ['unimensa'], menuData: [], canteens: CANTEENS
    };
    ui = await import('../src/ui/archive.js');
  });

  afterEach(() => vi.unstubAllGlobals());

  it('zeigt Satz, Gesamtzahl, die ersten 50 Gerichte und lädt die restlichen nach', async () => {
    ui.showArchive(state, modalState);
    await flush();
    expect(get('archive-view').classList.contains('hidden')).toBe(false);
    expect(get('archive-body').innerHTML).toContain('Seit 5. Oktober 2026: 2 Öffnungstage, 61 verschiedene Hauptgerichte.');
    expect(get('archive-count').textContent).toBe('61 Gerichte');
    expect(get('archive-list').innerHTML.match(/data-archive-row=/g)).toHaveLength(50);
    expect(get('archive-more').innerHTML).toContain('Weitere 11 anzeigen');
    click(get('archive-view'), { 'data-action': 'archive-more' });
    expect(get('archive-list').innerHTML.match(/data-archive-row=/g)).toHaveLength(61);
    expect(get('archive-more').innerHTML).toBe('');
  });

  it('maskiert Gerichtenamen und nennt Anzahl, letzten und nächsten Termin', async () => {
    ui.showArchive(state, modalState);
    await flush();
    const html = get('archive-list').innerHTML;
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x');
    expect(html).toContain('2-mal · zuletzt 6. Oktober');
    expect(html).toContain('Wieder am Do, 15. Oktober');
  });

  it('übernimmt die Ernährung der App als sichtbaren Startwert', async () => {
    state.diet = 'vegan';
    ui.showArchive(state, modalState);
    await flush();
    expect(get('archive-body').innerHTML).toContain('<option value="vegan" selected>');
    expect(get('archive-count').textContent).toBe('60 Gerichte');
  });

  it('zeichnet im Reiter Preise drei beschriftete Linien und eine Tabelle, auch mit Lücken', async () => {
    ui.showArchive(state, modalState);
    await flush();
    click(get('archive-view'), { 'data-action': 'archive-tab', 'data-tab': 'prices' });
    const svg = get('archive-chart-box').innerHTML;
    expect(svg.match(/<path /g)).toHaveLength(3);
    expect(svg).not.toMatch(/NaN|undefined|Infinity/);
    for (const label of ['Vegan', 'Vegetarisch', 'Fleisch/Fisch']) expect(svg).toContain(`>${label}</text>`);
    expect(get('archive-body').innerHTML).toContain('<table');
    expect(get('archive-chart-readout').innerHTML).toContain('Oktober 2026');
  });

  it('bietet bei einem Ladefehler an, es erneut zu versuchen', async () => {
    fetch.mockResolvedValueOnce({ ok: false, status: 404 });
    ui.showArchive(state, modalState);
    await flush();
    expect(get('archive-body').innerHTML).toContain('data-action="archive-retry"');
    click(get('archive-view'), { 'data-action': 'archive-retry' });
    await flush();
    expect(get('archive-count').textContent).toBe('61 Gerichte');
  });

  it('schließt und gibt den Fokus an den Menüknopf zurück', async () => {
    const focus = vi.spyOn(get('menu-btn'), 'focus');
    ui.showArchive(state, modalState);
    await flush();
    ui.hideArchive(modalState);
    expect(get('archive-view').classList.contains('hidden')).toBe(true);
    expect(focus).toHaveBeenCalled();
  });
});
