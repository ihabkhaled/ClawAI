import { FileErrorCode } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { VisualFormat } from '../enums/visual.enum';
import type { VisualLimits, VisualRenderOptions } from '../types/visual.types';
import { resolveChartData, toNumber } from '../utilities/chart-data.utility';
import { parseVisualSpec } from '../utilities/spec-parse.utility';
import { literal } from '../utilities/typst-scene.utility';
import { defaultVisualLimits, renderVisual } from '../utilities/visual-render.utility';
import { VISUAL_TRANSLATIONS } from '../visuals-translations';

const ALL = [VisualFormat.SVG, VisualFormat.PNG, VisualFormat.PDF];

const flow = (labels: string[], extra: object = {}): string =>
  JSON.stringify({
    type: 'flowchart',
    nodes: labels.map((label, index) => ({ id: `n${index}`, label })),
    edges: labels.slice(1).map((_, index) => ({ from: `n${index}`, to: `n${index + 1}` })),
    ...extra,
  });

const chart = (extra: object): string => JSON.stringify({ type: 'chart', chart: 'bar', ...extra });

const series = (categories: string[], values: Array<number | null>): object => ({
  categories,
  series: [{ name: 's', values }],
});

async function failure(spec: string, options: Partial<VisualRenderOptions> = {}): Promise<unknown> {
  return renderVisual(spec, { formats: [VisualFormat.SVG], ...options }).then(
    () => 'rendered',
    (error: unknown) => error,
  );
}

async function expectFiles(spec: string, csv?: string): Promise<void> {
  const result = await renderVisual(spec, { formats: ALL, csv });
  const [svg, png, pdf] = result.files.map((file) => file.bytes);
  expect(svg?.toString('utf8')).toMatch(/^<svg[\s\S]*viewBox=/u);
  expect(svg?.toString('utf8')).not.toMatch(/<text|<script|<foreignObject|<image/u);
  expect(png?.subarray(1, 4).toString()).toBe('PNG');
  expect(pdf?.subarray(0, 5).toString()).toBe('%PDF-');
}

const LOOP = JSON.stringify({
  type: 'flowchart',
  title: 'Refund',
  direction: 'across',
  nodes: [
    { id: 'a', label: 'request' },
    { id: 'b', label: 'ok?', shape: 'diamond' },
    { id: 'c', label: 'pay', shape: 'round' },
  ],
  edges: [
    { from: 'a', to: 'b' },
    { from: 'b', to: 'c', label: 'yes' },
    { from: 'b', to: 'a', label: 'no' },
    { from: 'a', to: 'c' },
  ],
});

const MIND = JSON.stringify({
  type: 'mindmap',
  root: {
    label: '时间管理',
    children: [{ label: '计划', children: [{ label: '每日' }] }, { label: '专注' }],
  },
});

const TIMELINE = JSON.stringify({
  type: 'timeline',
  events: [
    { when: '1789', label: 'क्रांति की शुरुआत' },
    { when: '1799', label: 'अंत' },
  ],
});

describe('rendering', () => {
  it.each([
    ['flowchart with a loop', LOOP],
    ['Arabic flowchart', flow(['طلب', 'مراجعة', 'دفع'], { title: 'عملية التوظيف' })],
    ['Chinese mind map', MIND],
    ['Hindi timeline', TIMELINE],
    ['Thai chart with a negative', chart({ data: series(['ม.ค.', 'ก.พ.'], [120, -30]) })],
    ['all-negative chart', chart({ data: series(['a', 'b'], [-1, -5]) })],
    ['pie', chart({ chart: 'pie', data: series(['a', 'b'], [40, 75]) })],
    ['donut of one slice', chart({ chart: 'donut', data: series(['a'], [3]) })],
    [
      'Persian stacked chart',
      chart({
        chart: 'stacked_bar',
        locale: 'fa',
        data: {
          categories: ['۱', '۲'],
          series: [
            { name: 'الف', values: [1, null] },
            { name: 'ب', values: [2, 3] },
          ],
        },
      }),
    ],
  ])('draws a %s as SVG, PNG and PDF', async (_name, spec) => {
    await expectFiles(spec);
  });

  it.each(['line', 'area', 'scatter'])('draws a %s chart from a CSV', async (kind) => {
    await expectFiles(
      chart({ chart: kind, table: { category: 'month', values: [{ column: 'sales' }] } }),
      'month;sales\nJan;1,200\nFeb;n/a\nMar;90\n',
    );
  });

  it('prints Typst code typed into a label instead of running it', async () => {
    await expectFiles(flow(['#read("/etc/passwd")', '"] #import "x', '\\']));
    expect(literal('a"b\\\n\u0000')).toBe('"a\\"b\\\\\\n "');
  });

  it('removes colour emoji and says so', async () => {
    const result = await renderVisual(flow(['go 🚀', 'stop ©']), { formats: [VisualFormat.SVG] });
    expect(result.emojiRemoved).toBe(true);
  });
});

describe('chart data', () => {
  const table = { category: 'region', values: [{ column: 'amount', aggregate: 'sum' }] };
  const resolve = (csv: string): ReturnType<typeof resolveChartData> => {
    const { spec } = parseVisualSpec(chart({ table }), defaultVisualLimits());
    return resolveChartData(spec as never, csv, defaultVisualLimits());
  };

  it('computes totals in code and counts the rows it left out', () => {
    const data = resolve('Region,Amount\nN,10\nS,5\nN,2.5\nS,abc\n');
    expect(data.categories).toEqual(['N', 'S']);
    expect(data.series[0]?.values).toEqual([12.5, 5]);
    expect(data.skippedRows).toBe(1);
  });

  it.each([
    ['1,234.5', 1234.5],
    ['۱۲۰', 120],
    ['১৫০', 150],
    ['-15 %', -15],
    ['1.234,5', null],
    ['1,23', null],
    ['=1+1', null],
    ['', null],
  ])('reads %j as %j', (cell, value) => {
    expect(toNumber(cell)).toBe(value);
  });
});

describe('refusals', () => {
  const slices = Array.from({ length: 13 }, (_, index) => `s${index}`);
  const bomb = `{"type":"mindmap","root":{"label":"r","children":[${'{"label":"c"},'.repeat(200)}{"label":"c"}]}}`;

  it.each([
    ['not JSON', 'chart pls', 'spec'],
    ['unknown type', '{"type":"poster"}', 'spec'],
    ['an image field', flow(['a'], { image: 'http://169.254.169.254/' }), 'spec'],
    ['a colour that is code', flow(['a'], { color: '#fff) #read(' }), 'spec'],
    ['a dangling edge', flow(['a'], { edges: [{ from: 'n0', to: 'zz' }] }), 'spec'],
    ['too many nodes', flow(Array.from({ length: 151 }, () => 'x')), 'nodes'],
    ['a bomb of a mind map', bomb, 'nodes'],
    ['absurdly deep JSON', `${'['.repeat(100_000)}${']'.repeat(100_000)}`, 'spec'],
    ['a huge label', flow(['x'.repeat(201)]), 'label_chars'],
    ['no data', chart({}), 'no_data'],
    ['no file', chart({ table: { category: 'a', values: [{ column: 'b' }] } }), 'no_data'],
    [
      'a negative pie',
      chart({ chart: 'pie', data: series(['a', 'b'], [40, -15]) }),
      'pie_negative',
    ],
    [
      '13 pie slices',
      chart({
        chart: 'pie',
        data: series(
          slices,
          slices.map(() => 1),
        ),
      }),
      'pie_slices',
    ],
  ])('refuses %s', async (_name, spec, check) => {
    expect(await failure(spec)).toMatchObject({ check });
  });

  it('names the columns it found when the asked one does not exist', async () => {
    const spec = chart({ table: { category: 'month', values: [{ column: 'margin' }] } });
    expect(await failure(spec, { csv: 'month,sales\nJan,1\n' })).toMatchObject({
      check: 'bad_column',
      params: { columns: 'month, sales' },
    });
  });

  it('refuses a PNG too large to be readable but still gives the SVG', async () => {
    const spec = flow(Array.from({ length: 150 }, (_, index) => `step ${index}`));
    expect(await failure(spec, { formats: [VisualFormat.PNG] })).toMatchObject({
      check: 'png_size',
      params: { what: 'pixels' },
    });
    expect(await failure(spec)).toBe('rendered');
    const area = { formats: [VisualFormat.PNG], limits: { maxPngPixels: 1000 } };
    const { params } = (await failure(flow(['a', 'b']), area)) as {
      params: { limit: number; got: number };
    };
    expect(params.limit).toBe(1000);
    expect(params.got).toBeGreaterThan(1000);
  });

  it('honours the switches, the timeout and an abort', async () => {
    const off: Partial<VisualLimits> = { pdfEnabled: false };
    expect(await failure(flow(['a']), { formats: [VisualFormat.PDF], limits: off })).toMatchObject({
      code: FileErrorCode.ENGINE_UNAVAILABLE,
    });
    expect(await failure(flow(['a']), { limits: { renderTimeoutMs: 1 } })).toMatchObject({
      code: FileErrorCode.TIMEOUT,
    });
    expect(await failure(flow(['a']), { signal: AbortSignal.abort() })).toMatchObject({
      code: FileErrorCode.CONVERSION_FAILED,
    });
  });

  it('has both footnotes in all 13 locales', () => {
    expect(Object.keys(VISUAL_TRANSLATIONS)).toHaveLength(13);
    for (const entry of Object.values(VISUAL_TRANSLATIONS)) {
      expect(entry.illustrative.length).toBeGreaterThan(3);
      expect(entry.skipped).toContain('{count}');
    }
  });
});
