import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const html = read('index.html');

function collectStaticImports(entry) {
  const seen = new Set();
  const walk = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const m of read(file).matchAll(/^\s*(?:import|export)\s[^;]*?from\s+['"](\.[^'"]+)['"]/gm)) {
      walk(path.posix.normalize(path.posix.join(path.posix.dirname(file), m[1])));
    }
  };
  walk(entry);
  return [...seen].sort();
}

describe('App-Hülle (index.html, manifest.json)', () => {
  it('lädt genau die Module des Startpfads per modulepreload vor', () => {
    const preloaded = [...html.matchAll(/<link rel="modulepreload" href="([^"]+)"/g)].map((m) => m[1]).sort();
    expect(preloaded).toEqual(collectStaticImports('app.js'));
  });

  it('verweist nur auf vorhandene lokale Dateien', () => {
    const refs = [...html.matchAll(/(?:href|src)="([^"#]+)"/g)].map((m) => m[1]).filter((ref) => !/^[a-z]+:/.test(ref));
    expect(refs.length).toBeGreaterThan(20);
    for (const ref of refs) expect(fs.existsSync(path.join(ROOT, ref)), ref).toBe(true);
    for (const m of read('fonts.css').matchAll(/url\(['"]?([^'")]+)/g)) {
      expect(fs.existsSync(path.join(ROOT, m[1])), m[1]).toBe(true);
    }
  });

  it('erlaubt Zoomen', () => {
    const viewport = html.match(/<meta name="viewport" content="([^"]+)"/)[1];
    expect(viewport).not.toMatch(/user-scalable|maximum-scale/);
  });

  it('zeigt das Startbild vor styles.css und in den Farben des Manifests', () => {
    expect(html.indexOf('id="app-splash"')).toBeLessThan(html.indexOf('rel="stylesheet"'));
    const manifest = JSON.parse(read('manifest.json'));
    expect(manifest.background_color).toBe('#FFD600');
    expect(manifest.theme_color).toBe('#FFD600');
    expect(html).toContain('background: #FFD600');
  });

  it('enthält jede in app.js und src/ui per getElementById gesuchte ID oder erzeugt sie dort', () => {
    const sources = ['app.js', ...fs.readdirSync(path.join(ROOT, 'src/ui')).map((f) => `src/ui/${f}`)].map(read).join('\n');
    const wanted = new Set([...sources.matchAll(/getElementById\('([^']+)'\)/g)].map((m) => m[1]));
    for (const id of wanted) {
      const exists = html.includes(`id="${id}"`) || sources.includes(`id="${id}"`) || sources.includes(`.id = '${id}'`);
      expect(exists, id).toBe(true);
    }
  });
});
