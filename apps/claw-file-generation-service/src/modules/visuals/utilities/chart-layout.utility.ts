import { CANVAS, CHART, COLORS, PALETTE } from '../constants/visual.constants';
import { ChartType, ShapeKind, TextAlign } from '../enums/visual.enum';
import type { AxisScale, ChartFrame } from '../types/layout.types';
import type { ChartData, ChartSpec, LaidOutScene, Point, Shape } from '../types/visual.types';
import { axisValues, formatValue, shortValue } from './chart-number.utility';
import { textShape, textWidth } from './scene.utility';

/** Exact bars, lines, points and slices from the numbers. Every number is drawn. */
export function layoutChart(spec: ChartSpec, data: ChartData): LaidOutScene {
  const items = data.series
    .flatMap((entry) => entry.values)
    .filter((value) => value !== null).length;
  if (spec.chart === ChartType.PIE || spec.chart === ChartType.DONUT) {
    return pie(spec, data, items);
  }
  const legend = data.series.length > 1 ? data.series.map((entry) => entry.name) : [];
  const frame = buildFrame(spec, data);
  const bottom = frame.y + frame.height + 56;
  const shapes = [
    ...axisShapes(spec, data, frame),
    ...plotShapes(spec, data, frame),
    ...legendShapes(legend, { x: CHART.axisWidth, y: bottom }),
  ];
  return { width: CHART.width, height: bottom + legend.length * CHART.legendRow, shapes, items };
}

function extent(spec: ChartSpec, data: ChartData): { low: number; high: number } {
  const stacked = spec.chart === ChartType.STACKED_BAR;
  let low = 0;
  let high = 0;
  for (const [index] of data.categories.entries()) {
    let up = 0;
    let down = 0;
    for (const entry of data.series) {
      const value = entry.values.at(index) ?? 0;
      up = stacked ? up + Math.max(value, 0) : Math.max(up, value);
      down = stacked ? down + Math.min(value, 0) : Math.min(down, value);
    }
    high = Math.max(high, up);
    low = Math.min(low, down);
  }
  return { low, high };
}

function buildFrame(spec: ChartSpec, data: ChartData): ChartFrame {
  const { low, high } = extent(spec, data);
  const x = CHART.axisWidth;
  // The name of the axis stands above its top number.
  const y = spec.yLabel === undefined ? CHART.labelRow : CHART.labelRow * 2;
  const area = { x, y, width: CHART.width - x - 8, height: CHART.height - 100 };
  const across = data.xValues === undefined ? null : acrossScale(data.xValues);
  return { ...area, ...axisScale(low, high), across };
}

/** The x axis of a scatter chart fits its data; it does not have to start at zero. */
function acrossScale(values: readonly number[]): AxisScale {
  const low = values.reduce((least, value) => Math.min(least, value), Number.POSITIVE_INFINITY);
  const high = values.reduce((most, value) => Math.max(most, value), Number.NEGATIVE_INFINITY);
  const pad = low === high ? Math.abs(low) / 2 || 1 : 0;
  return axisScale(low - pad, high + pad);
}

/** Round steps (1, 2 or 5 times a power of ten) that hold both ends. */
function axisScale(low: number, high: number): AxisScale {
  const rough = (high - low || 1) / 5;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step =
    [1, 2, 5, 10].map((factor) => factor * power).find((candidate) => candidate >= rough) ?? rough;
  const min = Math.floor(low / step) * step;
  const max = Math.ceil((high || (low < 0 ? 0 : step)) / step) * step;
  const count = Math.round((max - min) / step);
  const ticks = Array.from({ length: count + 1 }, (_, index) => min + index * step);
  return { min, max, ticks };
}

function xOf(frame: ChartFrame, scale: AxisScale, value: number): number {
  return frame.x + ((value - scale.min) / (scale.max - scale.min)) * frame.width;
}

/** Numbers under a scatter chart, each with its own grid line, kept inside the frame. */
function acrossShapes(spec: ChartSpec, frame: ChartFrame, scale: AxisScale): Shape[] {
  const values = axisValues(scale.ticks, spec.locale);
  const bottom = frame.y + frame.height;
  const room = frame.width / Math.max(scale.ticks.length - 1, 1);
  return scale.ticks.flatMap((tick, index): Shape[] => {
    const x = xOf(frame, scale, tick);
    const isLast = index === scale.ticks.length - 1;
    const edge = isLast ? { x: x - room, align: TextAlign.END } : { x, align: TextAlign.START };
    const isEdge = index === 0 || isLast;
    const { x: left, align } = isEdge ? edge : { x: x - room / 2, align: TextAlign.CENTER };
    const points = [
      { x, y: frame.y },
      { x, y: bottom },
    ];
    return [
      { kind: ShapeKind.LINE, points, stroke: COLORS.grid, width: 0.8 },
      textShape(
        values.at(index) ?? '',
        { x: left, y: bottom + 4, width: room, height: 16 },
        align,
        CANVAS.noteSize,
        COLORS.muted,
      ),
    ];
  });
}

function yOf(frame: ChartFrame, value: number): number {
  return frame.y + frame.height - ((value - frame.min) / (frame.max - frame.min)) * frame.height;
}

function axisShapes(spec: ChartSpec, data: ChartData, frame: ChartFrame): Shape[] {
  const { x: left, y: top, width, height } = frame;
  const note = CANVAS.noteSize;
  const shapes: Shape[] = [];
  const values = axisValues(frame.ticks, spec.locale);
  for (const [index, tick] of frame.ticks.entries()) {
    const y = yOf(frame, tick);
    const points = [
      { x: left, y },
      { x: left + width, y },
    ];
    const label = { x: 0, y: y - 8, width: left - 6, height: 16 };
    shapes.push(
      { kind: ShapeKind.LINE, points, stroke: tick === 0 ? COLORS.line : COLORS.grid, width: 0.8 },
      textShape(values.at(index) ?? '', label, TextAlign.END, note, COLORS.muted),
    );
  }
  if (frame.across !== null) {
    shapes.push(...acrossShapes(spec, frame, frame.across));
  }
  const names = frame.across === null ? data.categories : [];
  const every = Math.ceil(names.length / CHART.axisLabels) || 1;
  const slot = width / names.length;
  for (const [index, category] of names.entries()) {
    if (index % every === 0 && category !== '') {
      const room = Math.min(slot * every, left + width - (left + index * slot));
      const area = { x: left + index * slot, y: top + height + 4, width: room, height: 30 };
      shapes.push(textShape(category, area, TextAlign.CENTER, note));
    }
  }
  if (spec.xLabel !== undefined) {
    shapes.push(textShape(spec.xLabel, { x: left, y: top + height + 36, width, height: 16 }));
  }
  if (spec.yLabel !== undefined) {
    const area = { x: 0, y: 0, width: width / 2, height: 14 };
    shapes.push(textShape(spec.yLabel, area, TextAlign.START, note, COLORS.muted));
  }
  return shapes;
}

function seriesColor(spec: ChartSpec, index: number, total: number): string {
  const own = total === 1 ? spec.color : undefined;
  return own ?? (PALETTE.at(index % PALETTE.length) as string);
}

function plotShapes(spec: ChartSpec, data: ChartData, frame: ChartFrame): Shape[] {
  if (spec.chart === ChartType.BAR || spec.chart === ChartType.STACKED_BAR) {
    return barShapes(spec, data, frame);
  }
  const slot = frame.width / data.categories.length;
  const { across } = frame;
  const xAt = (at: number): number =>
    across === null
      ? frame.x + (at + 0.5) * slot
      : xOf(frame, across, data.xValues?.at(at) ?? across.min);
  return data.series.flatMap((entry, index) => {
    const points = entry.values.flatMap((value, at): Point[] =>
      value === null ? [] : [{ x: xAt(at), y: yOf(frame, value) }],
    );
    return lineShapes(spec.chart, points, frame, seriesColor(spec, index, data.series.length));
  });
}

function lineShapes(chart: ChartType, points: Point[], frame: ChartFrame, fill: string): Shape[] {
  const shapes: Shape[] = [];
  const first = points[0];
  const last = points.at(-1);
  if (chart === ChartType.AREA && first !== undefined && last !== undefined && points.length > 1) {
    const floor = yOf(frame, Math.max(frame.min, 0));
    const outline = [{ x: first.x, y: floor }, ...points, { x: last.x, y: floor }];
    shapes.push({ kind: ShapeKind.POLYGON, points: outline, fill: `${fill}55` });
  }
  const scatter = chart === ChartType.SCATTER;
  if (!scatter && points.length > 1) {
    shapes.push({ kind: ShapeKind.LINE, points, stroke: fill, width: 2 });
  }
  if (scatter || points.length <= CHART.labelledValues) {
    for (const point of points) {
      const area = { x: point.x - 2.5, y: point.y - 2.5, width: 5, height: 5 };
      shapes.push({ kind: ShapeKind.ELLIPSE, ...area, fill });
    }
  }
  return shapes;
}

/** How the numbers over the bars are written: whole, short, or not at all when even that has no room. */
function barLabels(
  spec: ChartSpec,
  data: ChartData,
  width: number,
): ((value: number) => string) | null {
  const values = data.series.flatMap((entry) => entry.values).filter((value) => value !== null);
  if (spec.chart === ChartType.STACKED_BAR || values.length > CHART.labelledValues) {
    return null;
  }
  const writers = [formatValue, shortValue].map(
    (write) => (value: number) => write(value, spec.locale),
  );
  const fits = (write: (value: number) => string): boolean =>
    values.every((value) => textWidth(write(value), CANVAS.noteSize) <= width);
  return writers.find(fits) ?? null;
}

function barShapes(spec: ChartSpec, data: ChartData, frame: ChartFrame): Shape[] {
  const slot = frame.width / data.categories.length;
  const total = data.series.length;
  const stacked = spec.chart === ChartType.STACKED_BAR;
  const width = stacked ? slot * 0.7 : (slot * 0.8) / total;
  const written = barLabels(spec, data, total === 1 ? slot : width);
  const stackUp = new Map<number, number>();
  const stackDown = new Map<number, number>();
  const shapes: Shape[] = [];
  for (const [seriesIndex, entry] of data.series.entries()) {
    const fill = seriesColor(spec, seriesIndex, total);
    for (const [index, value] of entry.values.entries()) {
      if (value === null) {
        continue;
      }
      const stack = value < 0 ? stackDown : stackUp;
      const base = stacked ? (stack.get(index) ?? 0) : 0;
      stack.set(index, base + value);
      const offset = stacked ? slot * 0.15 : slot * 0.1 + seriesIndex * width;
      const x = frame.x + index * slot + offset;
      const y = Math.min(yOf(frame, base), yOf(frame, base + value));
      const height = Math.abs(yOf(frame, base) - yOf(frame, base + value));
      shapes.push({ kind: ShapeKind.RECT, x, y, width, height, fill });
      if (written !== null) {
        const room = total === 1 ? slot : width;
        const top = value < 0 ? y + height : y - 14;
        const area = { x: x + (width - room) / 2, y: top, width: room, height: 14 };
        shapes.push(textShape(written(value), area, TextAlign.CENTER, CANVAS.noteSize));
      }
    }
  }
  return shapes;
}

function legendShapes(names: string[], at: Point, width = 320): Shape[] {
  return names.flatMap((name, index): Shape[] => {
    const y = at.y + index * CHART.legendRow;
    const fill = PALETTE.at(index % PALETTE.length) as string;
    const area = { x: at.x + 16, y, width, height: CHART.legendRow };
    return [
      { kind: ShapeKind.RECT, x: at.x, y: y + 3, width: 10, height: 10, fill },
      textShape(name, area, TextAlign.START),
    ];
  });
}

function arcPoints(centre: Point, radius: number, from: number, sweep: number): Point[] {
  const steps = Math.max(1, Math.ceil(sweep / 0.05));
  return Array.from({ length: steps + 1 }, (_, step) => {
    const at = from + (sweep * step) / steps;
    return { x: centre.x + radius * Math.cos(at), y: centre.y + radius * Math.sin(at) };
  });
}

function pie(spec: ChartSpec, data: ChartData, items: number): LaidOutScene {
  const radius = 140;
  const centre = { x: radius + 8, y: radius + 8 };
  const values = data.series[0]?.values ?? [];
  const total = values.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const shapes: Shape[] = [];
  const names: string[] = [];
  let angle = -Math.PI / 2;
  for (const [index, category] of data.categories.entries()) {
    const value = values.at(index) ?? null;
    if (value === null) {
      continue;
    }
    const sweep = (value / total) * Math.PI * 2;
    const arc = arcPoints(centre, radius, angle, sweep);
    angle += sweep;
    if (sweep > 0) {
      const points = sweep >= Math.PI * 2 - 1e-9 ? arc : [centre, ...arc];
      const fill = PALETTE.at(names.length % PALETTE.length) as string;
      shapes.push({ kind: ShapeKind.POLYGON, points, fill });
    }
    const percent = Math.round((value / total) * 1000) / 10;
    names.push(
      `${category}: ${formatValue(value, spec.locale)} (${formatValue(percent, spec.locale)}%)`,
    );
  }
  if (spec.chart === ChartType.DONUT) {
    const hole = radius * 0.55;
    const area = { x: centre.x - hole, y: centre.y - hole, width: hole * 2, height: hole * 2 };
    shapes.push({ kind: ShapeKind.ELLIPSE, ...area, fill: COLORS.background });
  }
  const height = Math.max(radius * 2 + 16, names.length * CHART.legendRow + 16);
  const widest = names.reduce((most, name) => Math.max(most, textWidth(name, CANVAS.textSize)), 0);
  const legendWidth = Math.min(320, widest + 8);
  shapes.push(...legendShapes(names, { x: radius * 2 + 40, y: 8 }, legendWidth));
  const width = radius * 2 + 56 + legendWidth;
  return { width, height, shapes, items };
}
