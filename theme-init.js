// Läuft synchron im <head>, damit das erste Bild schon das richtige Farbschema hat.
// Gleiche Regeln wie src/lib/theme.js (dort als Modul, hier vor allen Modulen).
(function initTheme() {
  let saved = null;
  try {
    // 'theme' ist der falsche Schlüssel aus v76 und früher, migrateStorage räumt ihn auf
    saved = localStorage.getItem('kstw_theme') || localStorage.getItem('theme');
  } catch {
    // Speicher gesperrt: Geräteeinstellung verwenden
  }
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const isDark = saved === 'dark' || (saved !== 'light' && prefersDark);
  document.documentElement.classList.toggle('dark', isDark);
  document.documentElement.classList.toggle('light', !isDark);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', isDark ? '#1B1C1C' : '#FFD600');
})();
