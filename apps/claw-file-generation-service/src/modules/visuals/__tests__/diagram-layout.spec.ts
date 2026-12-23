import { describe, expect, it } from 'vitest';

import { ShapeKind, TextAlign, VisualFormat } from '../enums/visual.enum';
import type { BoxArea, ChartSpec, FlowchartSpec, Point, Shape } from '../types/visual.types';
import { encodeBarcode } from '../utilities/barcode.utility';
import { resolveChartData } from '../utilities/chart-data.utility';
import { layoutChart } from '../utilities/chart-layout.utility';
import { formatValue } from '../utilities/chart-number.utility';
import { layoutFlowchart } from '../utilities/flowchart-layout.utility';
import { mirrorScene, textShape } from '../utilities/scene.utility';
import { parseVisualSpec } from '../utilities/spec-parse.utility';
import { defaultVisualLimits, renderVisual } from '../utilities/visual-render.utility';

const limits = defaultVisualLimits();
type Text = Extract<Shape, { kind: ShapeKind.TEXT }>;
type Line = Extract<Shape, { kind: ShapeKind.LINE }>;

function flowShapes(spec: object): Shape[] {
  const parsed = parseVisualSpec(JSON.stringify({ type: 'flowchart', ...spec }), limits).spec;
  return layoutFlowchart(parsed as FlowchartSpec).shapes;
}

function chartTexts(extra: object): Text[] {
  const json = JSON.stringify({ type: 'chart', chart: 'bar', ...extra });
  const spec = parseVisualSpec(json, limits).spec as ChartSpec;
  return textsOf(layoutChart(spec, resolveChartData(spec, undefined, limits)).shapes);
}

const textsOf = (shapes: Shape[]): Text[] =>
  shapes.filter((shape): shape is Text => shape.kind === ShapeKind.TEXT);
const linesOf = (shapes: Shape[]): Line[] =>
  shapes.filter((shape): shape is Line => shape.kind === ShapeKind.LINE);
const boxesOf = (shapes: Shape[]): BoxArea[] =>
  shapes.flatMap((shape) =>
    shape.kind === ShapeKind.RECT && shape.stroke !== undefined ? [shape] : [],
  );
const text = (shapes: Shape[], value: string): Text =>
  textsOf(shapes).find((shape) => shape.text === value) as Text;

const overlaps = (a: BoxArea, b: BoxArea): boolean =>
  a.x < b.x + b.width - 1 &&
  b.x < a.x + a.width - 1 &&
  a.y < b.y + b.height - 1 &&
  b.y < a.y + a.height - 1;

/** Whether a line passes through the inside of a box, by walking along it. */
const crosses = (points: Point[], box: BoxArea): boolean =>
  points.slice(1).some((to, index) => {
    const from = points[index] as Point;
    return Array.from({ length: 99 }, (_, step) => (step + 1) / 100).some((part) => {
      const x = from.x + (to.x - from.x) * part;
      const y = from.y + (to.y - from.y) * part;
      return (
        x > box.x + 1 && x < box.x + box.width - 1 && y > box.y + 1 && y < box.y + box.height - 1
      );
    });
  });

const nodes = (...labels: string[]): object[] => labels.map((label) => ({ id: label, label }));
const data = (values: number[]): object => ({
  data: { categories: values.map((_, index) => `c${index}`), series: [{ name: 's', values }] },
});

describe('flowchart', () => {
  it.each(['down', 'across'])('keeps long labels off the boxes and each other: %s', (direction) => {
    const shapes = flowShapes({
      direction,
      nodes: nodes('ask', 'pay', 'refuse', 'wait'),
      edges: [
        { from: 'ask', to: 'pay', label: 'the customer already paid' },
        { from: 'ask', to: 'refuse', label: 'the customer never paid' },
        { from: 'refuse', to: 'wait', label: 'asked for more time' },
      ],
    });
    const labels = ['the customer already paid', 'the customer never paid', 'asked for more time']
      .map((label) => textsOf(shapes).find((shape) => shape.text.replace('\u200b', '') === label))
      .filter((shape) => shape !== undefined);
    expect(labels).toHaveLength(3);
    for (const [index, label] of labels.entries()) {
      expect(boxesOf(shapes).filter((box) => overlaps(box, label))).toEqual([]);
      expect(labels.slice(index + 1).filter((other) => overlaps(other, label))).toEqual([]);
    }
  });

  it.each(['down', 'across'])('draws there-and-back arrows apart: %s', (direction) => {
    const shapes = flowShapes({
      direction,
      nodes: nodes('queued', 'running'),
      edges: [
        { from: 'queued', to: 'running', label: 'start' },
        { from: 'running', to: 'queued', label: 'pause' },
      ],
    });
    const [there, back] = linesOf(shapes).map((line) => line.points);
    expect(there?.[0]).not.toEqual(back?.at(-1));
    expect(overlaps(text(shapes, 'start'), text(shapes, 'pause'))).toBe(false);
  });

  it.each(['down', 'across'])('draws an arrow from a box to itself: %s', (direction) => {
    const shapes = flowShapes({
      direction,
      nodes: nodes('queued', 'running', 'done'),
      edges: [
        { from: 'queued', to: 'running' },
        { from: 'running', to: 'running', label: 'retry' },
        { from: 'running', to: 'done' },
      ],
    });
    const loop = linesOf(shapes).find((line) => line.points.length === 4);
    expect(loop?.arrow).toBe(true);
    expect(boxesOf(shapes).filter((box) => crosses(loop?.points ?? [], box))).toEqual([]);
    expect(boxesOf(shapes).filter((box) => overlaps(box, text(shapes, 'retry')))).toEqual([]);
  });

  it('writes every label over the arrows, never under one', () => {
    const shapes = flowShapes({
      nodes: nodes('a', 'b'),
      edges: [
        { from: 'a', to: 'b', label: 'one' },
        { from: 'b', to: 'a', label: 'two' },
      ],
    });
    const kinds = shapes.map((shape) => shape.kind);
    expect(kinds.lastIndexOf(ShapeKind.LINE)).toBeLessThan(kinds.indexOf(ShapeKind.RECT));
  });

  it('leads an arrow past a box in between, not behind it', () => {
    const shapes = flowShapes({
      direction: 'across',
      nodes: nodes('users', 'orders and everything about them', 'items', 'products'),
      edges: [
        { from: 'users', to: 'orders and everything about them' },
        { from: 'orders and everything about them', to: 'items' },
        { from: 'products', to: 'items' },
        { from: 'users', to: 'items' },
      ],
    });
    for (const line of linesOf(shapes)) {
      expect(boxesOf(shapes).filter((box) => crosses(line.points, box))).toEqual([]);
    }
  });
});

describe('right-to-left pictures', () => {
  it('mirrors places, and leaves "start" to the reading direction', () => {
    const shape = textShape('x', { x: 10, y: 0, width: 20, height: 5 }, TextAlign.START);
    const scene = mirrorScene({ width: 100, height: 10, shapes: [shape] });
    expect(scene.shapes[0]).toMatchObject({ x: 70, align: TextAlign.START });
  });
});

describe('numbers on a chart', () => {
  it.each([
    [0.000_01, undefined, '0.00001'],
    [0.1 + 0.2, undefined, '0.3'],
    [0, undefined, '0'],
    [2000.5, undefined, '2000.5'],
    [1_250_000, undefined, '1,250,000'],
    [-1_250_000.5, 'de', '-1.250.000,5'],
    [15_000, 'fr', '15\u202F000'],
    [15_000, 'not a locale!', '15,000'],
  ])('writes %d in %s as %s', (value, locale, expected) => {
    expect(formatValue(value, locale)).toBe(expected);
  });

  it('shortens a large axis and keeps the bar labels exact', () => {
    const found = chartTexts(data([1_250_000_000, 3_100_000_000])).map((shape) => shape.text);
    expect(found).toEqual(expect.arrayContaining(['1B', '4B', '1,250,000,000']));
  });

  it('writes an axis in full when short numbers would repeat', () => {
    const extra = {
      chart: 'scatter',
      data: { categories: ['20000001', '20000005'], series: [{ name: 's', values: [1, 2] }] },
    };
    const found = chartTexts(extra).map((shape) => shape.text);
    expect(found).toContain('20,000,001');
  });

  it('never writes bar labels over each other', () => {
    const values = Array.from({ length: 24 }, (_, index) => 1_234_567 + index);
    const labels = chartTexts(data(values)).filter((shape) => /^[\d.,]+[KM]?$/u.test(shape.text));
    for (const [index, label] of labels.entries()) {
      const needed = label.text.length * label.size * 0.5;
      const box = { ...label, x: label.x + (label.width - needed) / 2, width: needed };
      const next = labels[index + 1];
      expect(next !== undefined && next.y === label.y && box.x + needed > next.x + 6).toBe(false);
    }
  });

  it('keeps the name of the axis off its top number', () => {
    const texts = chartTexts({ ...data([1, 2]), yLabel: 'EGP' });
    const name = texts.find((shape) => shape.text === 'EGP') as Text;
    expect(texts.filter((shape) => shape !== name && overlaps(shape, name))).toEqual([]);
  });
});

describe('barcode', () => {
  it.each([
    ['5901234123457', undefined, 95, '5901234123457'],
    ['590123412345', 'ean13', 95, '5901234123457'],
    ['96385074', undefined, 67, '96385074'],
    ['036000291452', undefined, 95, '036000291452'],
    ['12345678', undefined, 79, '12345678'],
    ['Shelf 4', undefined, 112, 'Shelf 4'],
  ])('encodes %s as %s', (value, format, modules, shown) => {
    const code = encodeBarcode(value, format as never);
    expect(code.bars.reduce((sum, width) => sum + width, 0)).toBe(modules);
    expect(code.text).toBe(shown);
  });

  it.each([
    ['5901234123450', undefined],
    ['590123412345', undefined],
    ['12', 'ean13'],
    ['خبز', undefined],
  ])('refuses %s as %s', (value, format) => {
    expect(() => encodeBarcode(value, format as never)).toThrow(
      expect.objectContaining({ check: 'barcode' }),
    );
  });

  it('draws one, unmirrored under an Arabic title', async () => {
    const draw = async (title: string): Promise<string> => {
      const spec = JSON.stringify({ type: 'barcode', title, text: '96385074' });
      const { files } = await renderVisual(spec, { formats: [VisualFormat.SVG] });
      return files[0]?.bytes.toString('utf8') ?? '';
    };
    const bars = (svg: string): string[] => svg.match(/matrix\([\d. ]+\)/gu) ?? [];
    const [arabic, plain] = [await draw('خبز'), await draw('x')];
    expect(bars(plain).length).toBeGreaterThan(20);
    expect(bars(arabic).slice(0, 20)).toEqual(bars(plain).slice(0, 20));
  });
});
