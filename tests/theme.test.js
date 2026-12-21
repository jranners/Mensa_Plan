import { describe, it, expect } from 'vitest';
import { getThemePreference, setThemePreference, resolveIsDark } from '../src/lib/theme.js';

function createStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
}

describe('Farbschema', () => {
  it('liest und schreibt die Einstellung, unbekannte Werte gelten als "system"', () => {
    const storage = createStorage();
    expect(getThemePreference(storage)).toBe('system');
    setThemePreference('dark', storage);
    expect(getThemePreference(storage)).toBe('dark');
    setThemePreference('system', storage);
    expect(getThemePreference(storage)).toBe('system');
    expect(getThemePreference(createStorage({ kstw_theme: 'blau' }))).toBe('system');
  });

  it('folgt nur bei "system" dem Gerät', () => {
    expect(resolveIsDark('system', true)).toBe(true);
    expect(resolveIsDark('system', false)).toBe(false);
    expect(resolveIsDark('light', true)).toBe(false);
    expect(resolveIsDark('dark', false)).toBe(true);
  });
});
