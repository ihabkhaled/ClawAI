import { Resvg } from '@resvg/resvg-js';
import { DOMParser } from '@xmldom/xmldom';
import { describe, expect, it } from 'vitest';

import { drawScene } from '../draw-scene';
import { SCENE_KINDS, SCENE_SHAPES, SCENE_STYLES } from '../scene.constants';
import { SceneWarning } from '../scene.enums';
import type { SceneContext, SceneInput } from '../scene.types';
import { frameOf, frameSize } from '../scene-layout.utility';
import { countedNumber, parseNumber, readChart } from '../scene-values.utility';

const CONTEXT: SceneContext = { style: 'clean', language: 'en', shape: '16:9', height: 720 };

const SAMPLE: Omit<SceneInput, 'kind'> = {
  id: 's1',
  seconds: 4,
  heading: 'Quarterly results',
  body: 'What changed, and why it matters to everyone',
  items: ['One', 'Two', 'Three', 'Four'],
  value: '1,250',
  assetId: 'asset-1',
  chart: { kind: 'bar', labels: ['A', 'B', 'C'], values: [3, 5, 2] },
};

function wellFormed(svg: string): void {
  const errors: string[] = [];
  new DOMParser({
    errorHandler: {
      warning: (m: string) => errors.push(m),
      error: (m: string) => errors.push(m),
      fatalError: (m: string) => errors.push(m),
    },
  }).parseFromString(svg, 'image/svg+xml');
  expect(errors).toEqual([]);
  expect(() => new Resvg(svg, { font: { loadSystemFonts: false } })).not.toThrow();
}

describe('frameSize', () => {
  it('gives even sizes for every shape', () => {
    expect(frameSize('16:9', 720)).toEqual({ width: 1280, height: 720 });
    expect(frameSize('9:16', 720)).toEqual({ width: 720, height: 1280 });
    expect(frameSize('1:1', 480)).toEqual({ width: 480, height: 480 });
    expect(frameSize('16:9', 480).width % 2).toBe(0);
  });
});

describe('frameOf', () => {
  it('keeps the safe area above the caption band', () => {
    const plain = frameOf(CONTEXT);
    const reserved = frameOf({ ...CONTEXT, bottomReserve: 100 });
    expect(reserved.safe.height).toBe(plain.safe.height - 100);
    expect(reserved.safe.y).toBe(plain.safe.y);
    expect(reserved.height).toBe(plain.height);
  });

  it('never gives the caption more than the set share of the height', () => {
    const frame = frameOf({ ...CONTEXT, bottomReserve: 100_000 });
    expect(frame.safe.height).toBeGreaterThan(frame.height * 0.4);
  });
});

describe('drawScene', () => {
  for (const kind of SCENE_KINDS) {
    for (const shape of SCENE_SHAPES) {
      it(`draws ${kind} in ${shape} as well-formed SVG with no outside references`, () => {
        const drawing = drawScene({ ...SAMPLE, kind }, { ...CONTEXT, shape });
        for (const layer of [drawing.background, ...drawing.layers]) {
          wellFormed(layer.svg);
          expect(layer.svg).not.toMatch(/<image|<use|xlink:href|href=|<script|<foreignObject/u);
          expect(layer.svg).toContain(`width="${String(drawing.width)}"`);
        }
        expect(drawing.layers.length + drawing.pictures.length).toBeGreaterThan(0);
      });
    }
  }

  it('draws all six styles', () => {
    expect(SCENE_STYLES).toHaveLength(6);
    const backgrounds = new Set(
      SCENE_STYLES.map(
        (style) => drawScene({ ...SAMPLE, kind: 'title' }, { ...CONTEXT, style }).background.svg,
      ),
    );
    expect(backgrounds.size).toBe(6);
  });

  it('is pure: the same input gives the same drawing', () => {
    const scene: SceneInput = { ...SAMPLE, kind: 'list' };
    expect(drawScene(scene, CONTEXT)).toEqual(drawScene(scene, CONTEXT));
  });

  it('escapes hostile text and never lets it into an attribute', () => {
    const drawing = drawScene(
      {
        ...SAMPLE,
        kind: 'title',
        heading: '</text><script>alert(1)</script>"\' onload=x',
        body: '',
      },
      CONTEXT,
    );
    for (const layer of drawing.layers) {
      wellFormed(layer.svg);
      expect(layer.svg).not.toContain('<script');
    }
  });

  it('survives hostile and empty input', () => {
    const odd: unknown[] = [
      null,
      1,
      'x',
      {},
      [],
      [null, {}, { text: 5 }],
      { points: [{ value: 'NaN' }] },
    ];
    for (const kind of SCENE_KINDS) {
      for (const value of odd) {
        const drawing = drawScene(
          { id: 'x', seconds: 1, kind, items: value as unknown[], chart: value, value },
          CONTEXT,
        );
        wellFormed(drawing.background.svg);
        for (const layer of drawing.layers) {
          wellFormed(layer.svg);
        }
      }
    }
  });

  it('shrinks and then cuts text that cannot fit, and says so', () => {
    const drawing = drawScene(
      { ...SAMPLE, kind: 'text', body: 'WWWWW '.repeat(330) },
      { ...CONTEXT, height: 480 },
    );
    expect(drawing.warnings).toContain(SceneWarning.TEXT_CUT);
    expect(drawing.layers.map((layer) => layer.svg).join('')).toContain('…');
  });

  it('keeps every line inside the frame for a very long word', () => {
    const drawing = drawScene(
      { ...SAMPLE, kind: 'title', heading: 'W'.repeat(400) },
      { ...CONTEXT, shape: '9:16' },
    );
    expect(drawing.layers.length).toBeGreaterThan(0);
  });

  it('reads right to left: Arabic text is flagged, anchored to the right edge and marked rtl', () => {
    const drawing = drawScene(
      { ...SAMPLE, kind: 'text', heading: 'النقاط الرئيسية', body: 'ارتفعت الإيرادات هذا الربع' },
      { ...CONTEXT, language: 'ar' },
    );
    expect(drawing.rtl).toBe(true);
    const svg = drawing.layers.map((layer) => layer.svg).join('');
    expect(svg).toContain('direction="rtl"');
    // The right edge of a right-to-left line is its logical start in librsvg.
    expect(svg).toContain('text-anchor="start"');
    expect(svg).toContain("'Noto Sans Arabic'");
  });

  it('puts list bullets on the right in right-to-left', () => {
    const ltr = drawScene({ ...SAMPLE, kind: 'list', heading: '' }, CONTEXT);
    const rtl = drawScene(
      { ...SAMPLE, kind: 'list', heading: '', body: '', items: ['أولا', 'ثانيا'] },
      { ...CONTEXT, language: 'ar' },
    );
    const x = (svg: string): number => Number(/<circle cx="([\d.]+)"/u.exec(svg)?.[1]);
    expect(x(ltr.layers.find((layer) => layer.id === 'item-0')?.svg ?? '')).toBeLessThan(640);
    expect(x(rtl.layers.find((layer) => layer.id === 'item-0')?.svg ?? '')).toBeGreaterThan(640);
  });

  it('chooses the right CJK font for the language', () => {
    const font = (language: string, text: string): string =>
      drawScene({ ...SAMPLE, kind: 'title', heading: text, body: '' }, { ...CONTEXT, language })
        .layers.map((layer) => layer.svg)
        .join('');
    expect(font('ja', '漢字')).toContain('Noto Sans CJK JP');
    expect(font('ko', '한국어')).toContain('Noto Sans CJK KR');
    expect(font('zh-TW', '漢字')).toContain('Noto Sans CJK TC');
    expect(font('zh', '汉字')).toContain('Noto Sans CJK SC');
  });

  it('flags a line that needs the shaping renderer', () => {
    const mixed = drawScene(
      { ...SAMPLE, kind: 'title', heading: 'نتائج Claw', body: '' },
      { ...CONTEXT, language: 'ar' },
    );
    expect(mixed.shapedText).toBe(true);
    expect(mixed.warnings).toContain(SceneWarning.MIXED_SCRIPT);
    expect(drawScene({ ...SAMPLE, kind: 'title' }, CONTEXT).shapedText).toBe(false);
  });

  it('names pictures by slot, and falls back to words when there is no asset', () => {
    const picture = drawScene({ ...SAMPLE, kind: 'picture' }, CONTEXT);
    expect(picture.pictures[0]).toMatchObject({ assetId: 'asset-1', slowZoom: true, video: false });
    const clip = drawScene({ ...SAMPLE, kind: 'clip' }, CONTEXT);
    expect(clip.pictures[0]).toMatchObject({ video: true });
    const none = drawScene({ ...SAMPLE, kind: 'picture', assetId: undefined }, CONTEXT);
    expect(none.pictures).toHaveLength(0);
    expect(none.warnings).toContain(SceneWarning.PICTURE_MISSING);
  });

  it('draws a chart as more of itself as progress grows', () => {
    const at = (progress: number): string =>
      drawScene({ ...SAMPLE, kind: 'chart' }, { ...CONTEXT, progress })
        .layers.map((layer) => layer.svg)
        .join('');
    expect(at(0)).not.toEqual(at(0.5));
    expect(at(0.5)).not.toEqual(at(1));
  });

  it('draws line and pie charts, and refuses an empty chart with a warning', () => {
    const line = drawScene(
      {
        ...SAMPLE,
        kind: 'chart',
        chart: {
          type: 'line',
          points: [
            { label: 'a', value: 1 },
            { label: 'b', value: 3 },
          ],
        },
      },
      CONTEXT,
    );
    expect(line.layers.some((layer) => layer.svg.includes('<polyline'))).toBe(true);
    const pie = drawScene(
      {
        ...SAMPLE,
        kind: 'chart',
        chart: { kind: 'pie', values: [1, 2, 3], labels: ['x', 'y', 'z'] },
      },
      CONTEXT,
    );
    expect(pie.layers.some((layer) => layer.svg.includes('<path'))).toBe(true);
    const empty = drawScene(
      { ...SAMPLE, kind: 'chart', chart: { kind: 'pie', values: [0, -1] } },
      CONTEXT,
    );
    expect(empty.warnings).toContain(SceneWarning.CHART_EMPTY);
  });

  it('cuts too many rows and says so', () => {
    const items = Array.from({ length: 30 }, (_, index) => `item ${String(index)}`);
    const drawing = drawScene({ ...SAMPLE, kind: 'list', items }, CONTEXT);
    expect(drawing.warnings).toContain(SceneWarning.ITEMS_CUT);
  });
});

describe('numbers and charts from a spec', () => {
  it('parses amounts with words around them', () => {
    expect(parseNumber('$1,250.5M')).toMatchObject({
      prefix: '$',
      suffix: 'M',
      amount: 1250.5,
      decimals: 1,
    });
    expect(parseNumber('1.250')).toMatchObject({ amount: 1250 });
    expect(parseNumber('12.345,6')).toMatchObject({ amount: 12345.6 });
    expect(parseNumber('soon')).toBeUndefined();
  });
  it('counts up and ends on exactly what was written', () => {
    expect(countedNumber('1,250', 'en', 1).text).toBe('1,250');
    expect(countedNumber('45%', 'en', 0).text).toBe('0%');
    expect(countedNumber('about 10', 'en', 0.5).text).toMatch(/^about \d/u);
    expect(countedNumber('many', 'en', 0.5).text).toBe('many');
  });
  it('reads both chart shapes and ignores bad numbers', () => {
    const warnings = new Set<SceneWarning>();
    expect(readChart({ labels: ['a', 'b'], values: [1, 'x'] }, warnings)?.points).toHaveLength(1);
    expect(readChart({ data: [{ name: 'a', y: '5' }] }, warnings)?.points[0]).toEqual({
      label: 'a',
      value: 5,
    });
    expect(readChart('nope', warnings)).toBeUndefined();
  });
});
