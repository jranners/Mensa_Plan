/**
 * Farbschema: 'light', 'dark' oder 'system' (folgt dem Gerät). theme-init.js wendet denselben Wert vor dem ersten Bild an.
 */
export const THEME_KEY = 'kstw_theme';
export const THEME_META = { light: '#FFD600', dark: '#1B1C1C' };

export function getThemePreference(storage = globalThis.localStorage) {
  try {
    const saved = storage.getItem(THEME_KEY);
    return saved === 'light' || saved === 'dark' ? saved : 'system';
  } catch {
    return 'system';
  }
}

export function setThemePreference(pref, storage = globalThis.localStorage) {
  try {
    storage.setItem(THEME_KEY, ['light', 'dark'].includes(pref) ? pref : 'system');
  } catch {
    // Speicher nicht verfügbar: Schema gilt nur für diese Sitzung
  }
}

export function resolveIsDark(pref, prefersDark) {
  return pref === 'dark' || (pref !== 'light' && Boolean(prefersDark));
}

/**
 * Setzt Klassen auf <html> und die Farbe der Browserleiste.
 *
 * @param {'light'|'dark'|'system'} pref
 * @returns {boolean} true, wenn dunkel
 */
export function applyTheme(pref) {
  const prefersDark = globalThis.matchMedia?.('(prefers-color-scheme: dark)')?.matches;
  const isDark = resolveIsDark(pref, prefersDark);
  document.documentElement.classList.toggle('dark', isDark);
  document.documentElement.classList.toggle('light', !isDark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', isDark ? THEME_META.dark : THEME_META.light);
  return isDark;
}
