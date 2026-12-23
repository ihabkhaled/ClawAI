import { describe, expect, it } from 'vitest';

import { ShapeKind } from '../enums/visual.enum';
import type { ChartData, ChartSpec, LaidOutScene } from '../types/visual.types';
import { resolveChartData } from '../utilities/chart-data.utility';
import { layoutChart } from '../utilities/chart-layout.utility';
import { parseVisualSpec } from '../utilities/spec-parse.utility';
import { defaultVisualLimits } from '../utilities/visual-render.utility';

const limits = defaultVisualLimits();

function chart(extra: object): ChartSpec {
  return parseVisualSpec(JSON.stringify({ type: 'chart', chart: 'bar', ...extra }), limits)
    .spec as ChartSpec;
}

const scatter = { chart: 'scatter', table: { category: 'area', values: [{ column: 'price' }] } };
const sales = { table: { category: 'm', values: [{ column: 'sales' }] } };

const read = (csv: string, extra: object = {}): ChartData =>
  resolveChartData(chart({ ...sales, ...extra }), csv, limits);

const dots = (scene: LaidOutScene): number[] =>
  scene.shapes.flatMap((shape) =>
    shape.kind === ShapeKind.ELLIPSE ? [shape.x + shape.width / 2] : [],
  );

const labels = (scene: LaidOutScene): string[] =>
  scene.shapes.flatMap((shape) => (shape.kind === ShapeKind.TEXT ? [shape.text] : []));

describe('scatter', () => {
  const draw = (csv: string): LaidOutScene => {
    const spec = chart(scatter);
    return layoutChart(spec, resolveChartData(spec, csv, limits));
  };

  it('puts each point at its own x value', () => {
    const scene = draw('area,price\n10,1\n1000,2\n11,3\n');
    const [ten = 0, thousand = 0, eleven = 0] = dots(scene);
    expect(eleven).toBeGreaterThan(ten);
    expect(eleven - ten).toBeLessThan(2);
    expect(thousand - ten).toBeGreaterThan(400);
    expect(labels(scene)).toContain('1000');
    expect(labels(scene)).not.toContain('11');
  });

  it.each([
    ['one x value', 'area,price\n5,1\n5,2\n'],
    ['negative and decimal x', 'area,price\n-1.5,1\n2.25,2\n'],
    ['zero only', 'area,price\n0,1\n'],
  ])('keeps points inside the frame with %s', (_name, csv) => {
    const found = dots(draw(csv));
    expect(found.length).toBeGreaterThan(0);
    for (const x of found) {
      expect(x).toBeGreaterThanOrEqual(56);
      expect(x).toBeLessThanOrEqual(712);
    }
  });

  it('leaves out and counts a row whose x is not a number', () => {
    const data = resolveChartData(chart(scatter), 'area,price\n10,1\nn/a,2\n20,3\n', limits);
    expect(data).toMatchObject({ xValues: [10, 20], skippedRows: 1 });
    expect(data.series[0]?.values).toEqual([1, 3]);
  });

  it('keeps named categories when no x is a number', () => {
    const scene = draw('area,price\nnorth,1\nsouth,2\n');
    expect(labels(scene)).toEqual(expect.arrayContaining(['north', 'south']));
    expect(dots(scene)).toHaveLength(2);
  });

  it('plots typed-in numbers by value too', () => {
    const spec = chart({
      chart: 'scatter',
      data: { categories: ['1', '100', '2'], series: [{ name: 's', values: [1, 2, 3] }] },
    });
    const scene = layoutChart(spec, resolveChartData(spec, undefined, limits));
    const [one = 0, hundred = 0, two = 0] = dots(scene);
    expect(two - one).toBeLessThan(hundred - two);
  });
});

describe('numbers in a table are read one way or left out', () => {
  it('reads a semicolon file with dot-grouped thousands', () => {
    const data = read('m;sales\nJan;1.500\nFeb;2.300\nMar;800');
    expect(data.series[0]?.values).toEqual([1500, 2300, 800]);
    expect(data.skippedRows).toBe(0);
  });

  it.each([
    ['a decimal comma proven by its column', 'm;sales\na;1,500\nb;12,75', [1.5, 12.75], 0],
    ['quoted commas in a comma file', 'm,sales\na,"1,500"\nb,"12,75"', [1.5, 12.75], 0],
    ['a decimal dot proven by its column', 'm;sales\na;1.500\nb;2.25', [1.5, 2.25], 0],
    ['a leading zero as proof', 'm;sales\na;1.500\nb;0.750', [1.5, 0.75], 0],
    ['English thousands in a comma file', 'm,sales\na,"1,500"\nb,90', [1500, 90], 0],
    ['both separators', 'm;sales\na;1.234,5\nb;2.000', [1234.5, 2000], 0],
    ['several groups', 'm\tsales\na\t1.234.567\nb\t2.000', [1_234_567, 2000], 0],
    ['an unprovable comma in a semicolon file', 'm;sales\na;1,500\nb;90', [null, 90], 1],
    ['an unprovable dot in a tab file', 'm\tsales\na\t1.500\nb\t90', [null, 90], 1],
  ])('%s', (_name, csv, values, skipped) => {
    const data = read(csv);
    expect(data.series[0]?.values).toEqual(values);
    expect(data.skippedRows).toBe(skipped);
  });

  it('uses the language of the chart for an unprovable comma', () => {
    expect(read('m;sales\na;1,500\nb;90', { locale: 'de' }).series[0]?.values).toEqual([1.5, 90]);
  });
});
