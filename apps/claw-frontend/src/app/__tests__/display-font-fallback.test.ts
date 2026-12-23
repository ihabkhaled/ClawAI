import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const SRC = resolve(__dirname, '..', '..');
const FONTS = readFileSync(join(SRC, 'app/fonts.ts'), 'utf8');
const CSS = readFileSync(join(SRC, 'styles/display-font-fallback.css'), 'utf8');
// One entry per `@font-face { ... }` block that names the stand-in family.
const FACES = CSS.split('@font-face')
  .slice(1)
  .filter((block) => block.includes('font-family: ArchivoFallback;'));
const DISPLAY_FONT =
  /export const editorialDisplay = localFont\(\{[\s\S]*?\n\}\);/u.exec(FONTS)?.[0] ?? '';

// 2026-12-23: the title of /features/files-from-chat grew from two lines to three when the display font
// (Archivo) arrived, a layout shift of 0.206 at 412 px. next/font's own stand-in is `local("Arial")` with no
// weight, so an 800 title used Arial Regular with a synthesised bold, 8.8% narrower than Archivo 800.
describe('the display font stand-in (metric-matched fallback)', () => {
  it('replaces the generated fallback with our own', () => {
    expect(DISPLAY_FONT).toContain('adjustFontFallback: false');
    expect(DISPLAY_FONT).toMatch(/fallback: \['ArchivoFallback'\]/u);
  });

  it.each(['600', '700', '800'])(
    'has a real bold face with its own size-adjust at weight %s',
    (weight) => {
      expect(DISPLAY_FONT).toContain(`archivo-latin-${weight}-normal.woff2`);
      const face = FACES.find((block) => block.includes(`font-weight: ${weight};`));
      expect(face, `no ArchivoFallback face at ${weight}`).toBeDefined();
      expect(face).toMatch(/local\(['"]Arial Bold['"]\)/u);
      expect(face).toMatch(/size-adjust: [\d.]+%/u);
      expect(face).toMatch(/ascent-override: [\d.]+%/u);
      expect(face).toMatch(/descent-override: [\d.]+%/u);
      expect(face).toContain('line-gap-override: 0%;');
    },
  );

  it('is loaded by the root layout, once', () => {
    const layout = readFileSync(join(SRC, 'app/layout.tsx'), 'utf8');
    expect(layout.match(/display-font-fallback\.css/gu)?.length).toBe(1);
  });
});
