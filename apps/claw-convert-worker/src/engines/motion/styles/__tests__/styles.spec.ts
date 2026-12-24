import { describe, expect, it } from 'vitest';

import { MOTION_STYLE_IDS, MOTION_STYLES } from '../styles.constants';
import { MotionStyleId } from '../styles.enums';
import {
  contrastRatio,
  fontFamilyValue,
  getStyle,
  parseStyleId,
  scaledPx,
} from '../styles.utility';

const NOTO_FAMILIES = new Set([
  'Noto Sans',
  'Noto Sans Display',
  'Noto Sans Mono',
  'Noto Serif',
  'Noto Serif Display',
  'Noto Sans Arabic',
  'Noto Kufi Arabic',
  'Noto Naskh Arabic',
  'Noto Sans CJK SC',
  'Noto Sans CJK JP',
  'Noto Sans CJK KR',
  'Noto Serif CJK SC',
  'Noto Serif CJK JP',
  'Noto Serif CJK KR',
]);

describe('motion styles', () => {
  it('has the six ids and getStyle returns each', () => {
    expect([...MOTION_STYLE_IDS].sort()).toEqual([
      'bold',
      'clean',
      'neon',
      'night',
      'paper',
      'story',
    ]);
    for (const id of MOTION_STYLE_IDS) expect(getStyle(id).id).toBe(id);
  });

  it.each(MOTION_STYLE_IDS)('%s: text is readable on its backdrop and surface', (id) => {
    const { colours } = getStyle(id);
    for (const ground of [colours.background, colours.backgroundEnd, colours.surface]) {
      expect(contrastRatio(colours.text, ground)).toBeGreaterThanOrEqual(7);
      expect(contrastRatio(colours.textMuted, ground)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(MOTION_STYLE_IDS)('%s: accent, accent text and chart colours pass', (id) => {
    const { colours, captions } = getStyle(id);
    expect(contrastRatio(colours.accentText, colours.accent)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(colours.accent, colours.background)).toBeGreaterThanOrEqual(3);
    for (const colour of colours.chart)
      expect(contrastRatio(colour, colours.background)).toBeGreaterThanOrEqual(3);
    expect(new Set(colours.chart).size).toBe(6);
    expect(contrastRatio(captions.text, captions.background)).toBeGreaterThanOrEqual(7);
  });

  it.each(MOTION_STYLE_IDS)('%s: only fonts that the worker image installs', (id) => {
    const { fonts } = getStyle(id);
    const stacks = [
      fonts.heading,
      fonts.body,
      fonts.headingArabic,
      fonts.bodyArabic,
      fonts.headingCjk,
      fonts.bodyCjk,
    ];
    for (const stack of stacks) {
      expect(stack.length).toBeGreaterThan(0);
      for (const name of stack) expect(NOTO_FAMILIES.has(name)).toBe(true);
    }
  });

  it.each(MOTION_STYLE_IDS)('%s: sizes are fractions of the height and ordered', (id) => {
    const { sizes, captions } = getStyle(id);
    expect(sizes.title).toBeGreaterThan(sizes.heading);
    expect(sizes.heading).toBeGreaterThan(sizes.body);
    expect(sizes.body).toBeGreaterThanOrEqual(0.04 - 1e-9);
    expect(sizes.caption).toBeGreaterThanOrEqual(0.038);
    expect(sizes.margin).toBeLessThan(0.15);
    expect(captions.opacity).toBeGreaterThan(0);
    expect(captions.opacity).toBeLessThanOrEqual(1);
  });

  it('gives each style its own idea, accent, motion and colour', () => {
    const styles = Object.values(MOTION_STYLES);
    expect(new Set(styles.map((s) => s.colours.accent)).size).toBe(6);
    expect(new Set(styles.map((s) => s.colours.background + s.colours.backgroundEnd)).size).toBe(6);
    expect(new Set(styles.map((s) => s.idea)).size).toBe(6);
    expect(new Set(styles.map((s) => s.accent.shape)).size).toBeGreaterThanOrEqual(5);
  });

  it('parses ids and rejects anything else', () => {
    expect(parseStyleId('neon')).toBe(MotionStyleId.NEON);
    expect(parseStyleId('Neon')).toBeUndefined();
    expect(parseStyleId('constructor')).toBeUndefined();
  });

  it('formats a font stack and scales a size', () => {
    expect(fontFamilyValue(['Noto Sans', 'Noto Serif'])).toBe("'Noto Sans', 'Noto Serif'");
    expect(scaledPx(0.1, 720)).toBe(72);
  });
});
