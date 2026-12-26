import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const testDir = dirname(fileURLToPath(import.meta.url));
const srcDir = resolve(testDir, '..');

function walkFiles(dir: string, predicate: (name: string) => boolean): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full, predicate));
    } else if (predicate(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe('CSS @layer & CSS Modules architecture invariants', () => {
  it('declares explicit @layer order first in styles/layers.css and wraps all global stylesheets', () => {
    const layersCss = readFileSync(join(srcDir, 'styles/layers.css'), 'utf8');
    expect(layersCss).toContain('@layer tokens, base, primitives, features, overrides;');

    const expectedLayers: Record<string, string> = {
      'tokens.css': '@layer tokens',
      'base.css': '@layer base',
      'layout.css': '@layer primitives',
      'primitives.css': '@layer primitives',
      'overlays.css': '@layer primitives',
      'forms.css': '@layer primitives',
      'markdown.css': '@layer primitives',
    };
    for (const [file, layer] of Object.entries(expectedLayers)) {
      const text = readFileSync(join(srcDir, 'styles', file), 'utf8');
      expect(text, `${file} should declare ${layer}`).toContain(layer);
    }
  });

  it('uses CSS Modules exclusively inside src/features/ and wraps every module in @layer features', () => {
    const cssFiles = walkFiles(join(srcDir, 'features'), (n) => n.endsWith('.css'));
    expect(cssFiles.length).toBeGreaterThanOrEqual(25);
    for (const f of cssFiles) {
      expect(f.endsWith('.module.css'), `Feature stylesheet must be a CSS Module: ${f}`).toBe(true);
      const text = readFileSync(f, 'utf8');
      expect(text, `${f} must wrap rules inside @layer features`).toContain('@layer features');
    }
  });

  it('does not apply backdrop-filter blur on scrolling cards under body.v2-has-bg', () => {
    const layoutCss = readFileSync(join(srcDir, 'styles/layout.css'), 'utf8');
    const bgCardRules = [
      ...layoutCss.matchAll(/body\.v2-has-bg\s+:where\([^)]*\.v2-card[^)]*\)\s*\{([^}]*)\}/g),
    ];
    expect(bgCardRules.length).toBeGreaterThan(0);
    for (const match of bgCardRules) {
      expect(match[1]).not.toMatch(/backdrop-filter/i);
    }
  });

  it('places body.v2-has-bg page transparency inside @layer overrides so it wins over @layer features pages', () => {
    const layoutCss = readFileSync(join(srcDir, 'styles/layout.css'), 'utf8');
    const overridesIdx = layoutCss.indexOf('@layer overrides');
    expect(overridesIdx).toBeGreaterThan(-1);
    const overridesBlock = layoutCss.slice(overridesIdx);
    expect(overridesBlock).toContain('body.v2-has-bg :where(.page-container, .page-view, .page-view > *)');
    expect(overridesBlock).toContain('background: transparent;');
  });

  it('defines base card primitives (.v2-scheme, .v2-tcard, .v2-choice) in styles/primitives.css', () => {
    const primitivesCss = readFileSync(join(srcDir, 'styles/primitives.css'), 'utf8');
    for (const cls of ['.v2-scheme {', '.v2-tcard {', '.v2-choice {']) {
      expect(primitivesCss, `primitives.css must define ${cls}`).toContain(cls);
    }
    const modsCss = readFileSync(join(srcDir, 'features/mods/ModsPage.module.css'), 'utf8');
    expect(modsCss).toContain('.cfg-row :where(input[type="text"]');
    expect(modsCss).toContain('background: var(--ui-input-bg);');
  });
});
