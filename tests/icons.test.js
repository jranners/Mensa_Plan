import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { SVG_ICONS } from '../data/icons.js';

const ROOT = path.resolve(__dirname, '..');

function collectSources() {
  const files = ['app.js'];
  for (const dir of ['src/ui', 'src/lib']) {
    for (const name of fs.readdirSync(path.join(ROOT, dir))) {
      if (name.endsWith('.js')) files.push(`${dir}/${name}`);
    }
  }
  return files.map((file) => ({ file, src: fs.readFileSync(path.join(ROOT, file), 'utf8') }));
}

// Zeichenketten im Icon-Argument, auch in Ternären: getIconHTML(isFav ? 'favorite' : 'favorite_border', '…')
function iconNamesIn(src) {
  const names = [];
  const literals = (text) => [...text.matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]);
  for (const m of src.matchAll(/getIconHTML\(([^,)]*)/g)) names.push(...literals(m[1]));
  for (const m of src.matchAll(/showToast\(\s*[^;]*?,\s*((?:[^,;]*\?\s*)?'[a-z_]+'(?:\s*:\s*'[a-z_]+')?)\s*[,)]/g)) names.push(...literals(m[1]));
  for (const m of src.matchAll(/\b(?:icon|brandIcon|emptyIcon|iconName)\s*[:=]\s*([^,;\n]*)/g)) names.push(...literals(m[1]));
  return names;
}

describe('Icons', () => {
  it('kennt jedes im Code verwendete Icon (sonst erscheint das Besteck als Ersatz)', () => {
    let checked = 0;
    for (const { file, src } of collectSources()) {
      for (const name of iconNamesIn(src)) {
        checked++;
        expect(Object.hasOwn(SVG_ICONS, name), `Icon "${name}" aus ${file} fehlt in data/icons.js`).toBe(true);
      }
    }
    expect(checked).toBeGreaterThan(20);
  });

  it('liefert für jedes Icon ein dekoratives SVG', () => {
    for (const [name, svg] of Object.entries(SVG_ICONS)) {
      expect(svg, name).toMatch(/^<svg aria-hidden="true"[\s\S]*<\/svg>$/);
    }
  });
});
