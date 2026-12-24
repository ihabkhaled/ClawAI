/* oxlint-disable security/detect-object-injection -- indexes are positions inside lists this file sized itself; keys come from closed tables */
import {
  EASING_POWER,
  FULL_TURN,
  GRID_LINES,
  LINE_PLOT_RATIO,
  NO_PICTURES,
  WIDE_RATIO,
} from './scene-internal.constants';
import { LINE_HEIGHT_BODY, MIN_TEXT_UNITS } from './scene.constants';
import { ChartKind, SceneLayerRole, SceneWarning, TextAlign } from './scene.enums';
import type {
  Box,
  ChartData,
  DigitSystem,
  DrawContext,
  FittedText,
  SceneInput,
  SceneLayer,
  ScenePart,
} from './scene.types';
import { bodyBlock, headingBlock, textsOf } from './scene-blocks.utility';
import {
  circle,
  fitText,
  flow,
  fmt,
  makeLayer,
  plainLine,
  rectangle,
  startX,
  textElements,
  typeScale,
} from './scene-layout.utility';
import { drawRows, rowHeightFor } from './scene-rows.utility';
import { applyDigits } from './scene-digits.utility';
import { measureText } from './scene-text.utility';
import { formatNumber, readChart } from './scene-values.utility';
import { drawText } from './draw-words.scenes';

function eased(progress: number): number {
  return 1 - (1 - Math.min(1, Math.max(0, progress))) ** EASING_POWER;
}

function valueText(value: number, unit: string, language: string, digits: DigitSystem): string {
  const number = applyDigits(formatNumber(value, language), digits);
  if (unit === '') {
    return number;
  }
  return unit === '%' ? `${number}%` : `${number} ${unit}`;
}

function labelFit(
  ctx: DrawContext,
  text: string,
  width: number,
  height: number,
  maxUnits: number,
): FittedText {
  return fitText(
    ctx,
    text,
    { width, height },
    {
      maxSize: maxUnits * ctx.frame.unit,
      minSize: MIN_TEXT_UNITS * ctx.frame.unit,
      weight: ctx.palette.bodyWeight,
      lineHeight: LINE_HEIGHT_BODY,
      singleLine: true,
    },
  );
}

function drawBars(ctx: DrawContext, area: Box, data: ChartData): SceneLayer[] {
  const { unit } = ctx.frame;
  const { points } = data;
  const k = typeScale(ctx);
  const gap = 1.8 * unit * k;
  const rowHeight = rowHeightFor(area, points.length, 12 * unit * k, gap);
  const labelWidth = area.width * 0.3;
  const labelGap = 2 * unit;
  const maxAbs = Math.max(...points.map((point) => Math.abs(point.value)), Number.EPSILON);
  const values = points.map((point) => valueText(point.value, data.unit, ctx.language, ctx.digits));
  const size = Math.min(
    4.8 * unit * k,
    ...points.map((point) => labelFit(ctx, point.label, labelWidth, rowHeight, 4.8 * k).size),
  );
  const valueWidth =
    Math.max(...values.map((text) => measureText(text, size, ctx.palette.headingWeight))) + unit;
  const trackWidth = Math.max(unit, area.width - labelWidth - labelGap - valueWidth - unit);
  const total = rowHeight * points.length + gap * Math.max(0, points.length - 1);
  const first = area.y + Math.max(0, (area.height - total) / 2);
  const progress = eased(ctx.progress);
  const layers: SceneLayer[] = [];
  for (const [index, point] of points.entries()) {
    const top = first + index * (rowHeight + gap);
    const label = fitText(
      ctx,
      point.label,
      { width: labelWidth, height: rowHeight },
      {
        maxSize: size,
        minSize: size,
        weight: ctx.palette.bodyWeight,
        lineHeight: LINE_HEIGHT_BODY,
      },
    );
    const length = (Math.abs(point.value) / maxAbs) * trackWidth * progress;
    const barHeight = Math.min(rowHeight * 0.7, 6.4 * unit * k);
    const barLeft = startX(ctx, area, labelWidth + labelGap, length);
    const colour =
      point.value < 0
        ? (ctx.palette.series[4] ?? ctx.palette.accent)
        : (ctx.palette.series[index % ctx.palette.series.length] ?? ctx.palette.accent);
    const valueArea = {
      x: ctx.rtl ? barLeft - unit - valueWidth : barLeft + length + unit,
      y: top + (rowHeight - size * LINE_HEIGHT_BODY) / 2,
      width: valueWidth,
    };
    const valueFit = plainLine(values[index] ?? '', size, LINE_HEIGHT_BODY);
    const body =
      textElements(
        ctx,
        label,
        {
          x: area.x + (ctx.rtl ? area.width - labelWidth : 0),
          y: top + (rowHeight - label.height) / 2,
          width: labelWidth,
        },
        {
          weight: ctx.palette.bodyWeight,
          fill: ctx.palette.text,
          align: TextAlign.START,
        },
      ) +
      (length > 0
        ? rectangle(
            { x: barLeft, y: top + (rowHeight - barHeight) / 2, width: length, height: barHeight },
            unit * 0.6,
            colour,
          )
        : '') +
      textElements(ctx, valueFit, valueArea, {
        weight: ctx.palette.headingWeight,
        fill: ctx.palette.text,
        align: TextAlign.START,
      });
    layers.push(
      makeLayer(
        ctx,
        `bar-${String(index)}`,
        SceneLayerRole.CHART,
        { x: area.x, y: top, width: area.width, height: rowHeight },
        body,
      ),
    );
  }
  return layers;
}

function drawLine(ctx: DrawContext, area: Box, data: ChartData): SceneLayer[] {
  const { unit } = ctx.frame;
  const { points } = data;
  const k = typeScale(ctx);
  const labelBand = 7 * unit * k;
  const plotWidth = area.width - 8 * unit;
  const room = area.height - labelBand - 5 * unit;
  // A line chart is not stretched to a tall frame: it keeps a pleasant shape and sits in the middle.
  const plotHeight = Math.min(room, plotWidth * LINE_PLOT_RATIO);
  const plot: Box = {
    x: area.x + 4 * unit,
    y: area.y + 5 * unit + (room - plotHeight) / 2,
    width: plotWidth,
    height: plotHeight,
  };
  const frameBox: Box = {
    x: area.x,
    y: plot.y - 3 * unit,
    width: area.width,
    height: plotHeight + labelBand + 6 * unit,
  };
  const lows = Math.min(...points.map((point) => point.value));
  const highs = Math.max(...points.map((point) => point.value));
  const span = highs - lows === 0 ? Math.max(1, Math.abs(highs)) : highs - lows;
  const low = lows - span * 0.12;
  const high = highs + span * 0.12;
  const last = Math.max(1, points.length - 1);
  const xOf = (index: number): number => {
    const offset = (index / last) * plot.width;
    return ctx.rtl ? plot.x + plot.width - offset : plot.x + offset;
  };
  const yOf = (value: number): number => plot.y + plot.height * (1 - (value - low) / (high - low));
  const progress = eased(ctx.progress);
  const grid = Array.from({ length: GRID_LINES + 1 }, (_, line) => {
    const y = plot.y + (plot.height * line) / GRID_LINES;
    return `<line x1="${fmt(plot.x)}" y1="${fmt(y)}" x2="${fmt(plot.x + plot.width)}" y2="${fmt(y)}" stroke="${ctx.palette.muted}" stroke-opacity="0.22" stroke-width="${fmt(unit * 0.2)}"/>`;
  }).join('');
  const coordinates = points.map((point, index) => ({ x: xOf(index), y: yOf(point.value) }));
  let length = 0;
  for (let index = 1; index < coordinates.length; index += 1) {
    const from = coordinates[index - 1];
    const to = coordinates[index];
    if (from && to) {
      length += Math.hypot(to.x - from.x, to.y - from.y);
    }
  }
  const dash = Math.ceil(length) + 1;
  const stroke = `stroke="${ctx.palette.accent}" stroke-width="${fmt(unit * 0.8)}" stroke-linecap="round" stroke-linejoin="round" fill="none"`;
  const line =
    coordinates.length > 1
      ? `<polyline points="${coordinates.map((c) => `${fmt(c.x)},${fmt(c.y)}`).join(' ')}" ${stroke} stroke-dasharray="${fmt(dash)} ${fmt(dash)}" stroke-dashoffset="${fmt(dash * (1 - progress))}"/>`
      : '';
  const shown = coordinates.filter((_, index) => progress + 1e-9 >= index / last);
  const dots = shown.map((c) => circle(c.x, c.y, unit * 1.1, ctx.palette.accent)).join('');
  const slot = plot.width / last;
  const everyOther = slot < 9 * unit;
  const labelSize = 3.8 * unit * k;
  const texts = points
    .map((point, index) => {
      const c = coordinates[index];
      if (!c) {
        return '';
      }
      const labelWidth = Math.min(everyOther ? slot * 2 : slot, area.width / 2);
      const axis =
        everyOther && index % 2 === 1
          ? ''
          : textElements(
              ctx,
              labelFit(ctx, point.label, labelWidth, labelBand, 3.8 * k),
              { x: c.x - labelWidth / 2, y: plot.y + plot.height + 2 * unit, width: labelWidth },
              {
                weight: ctx.palette.bodyWeight,
                fill: ctx.palette.muted,
                align: TextAlign.CENTER,
              },
            );
      const wanted = points.length <= 8 && progress + 1e-9 >= index / last;
      const valueFit = plainLine(
        valueText(point.value, data.unit, ctx.language, ctx.digits),
        labelSize,
        LINE_HEIGHT_BODY,
      );
      const value = wanted
        ? textElements(
            ctx,
            valueFit,
            { x: c.x - 8 * unit, y: c.y - labelSize * 2.1, width: 16 * unit },
            { weight: ctx.palette.headingWeight, fill: ctx.palette.text, align: TextAlign.CENTER },
          )
        : '';
      return axis + value;
    })
    .join('');
  return [
    makeLayer(ctx, 'grid', SceneLayerRole.SHAPE, frameBox, grid),
    makeLayer(ctx, 'line', SceneLayerRole.CHART, plot, line + dots),
    makeLayer(ctx, 'labels', SceneLayerRole.TEXT, frameBox, texts),
  ];
}

function slicePath(cx: number, cy: number, radius: number, from: number, sweep: number): string {
  const end = from + sweep;
  const point = (angle: number): string =>
    `${fmt(cx + radius * Math.cos(angle))} ${fmt(cy + radius * Math.sin(angle))}`;
  return `M ${fmt(cx)} ${fmt(cy)} L ${point(from)} A ${fmt(radius)} ${fmt(radius)} 0 ${sweep > Math.PI ? '1' : '0'} 1 ${point(end)} Z`;
}

function drawPie(ctx: DrawContext, area: Box, data: ChartData): SceneLayer[] {
  const { unit } = ctx.frame;
  const slices = data.points.filter((point) => point.value > 0);
  const sum = slices.reduce((total, point) => total + point.value, 0);
  const wide = ctx.frame.width >= ctx.frame.height * WIDE_RATIO;
  const gap = 4 * unit;
  const diameter = wide
    ? Math.min(area.height, area.width * 0.48)
    : Math.min(area.width, area.height * 0.55);
  const pieBox: Box = {
    x: startX(ctx, area, 0, diameter),
    y: wide ? area.y + (area.height - diameter) / 2 : area.y,
    width: diameter,
    height: diameter,
  };
  const legendArea: Box = wide
    ? {
        x: startX(ctx, area, diameter + gap, area.width - diameter - gap),
        y: area.y,
        width: area.width - diameter - gap,
        height: area.height,
      }
    : {
        x: area.x,
        y: area.y + diameter + gap,
        width: area.width,
        height: Math.max(0, area.height - diameter - gap),
      };
  const cx = pieBox.x + diameter / 2;
  const cy = pieBox.y + diameter / 2;
  const turn = eased(ctx.progress) * FULL_TURN;
  const paths: string[] = [];
  let from = -Math.PI / 2;
  for (const [index, point] of slices.entries()) {
    const sweep = (point.value / sum) * FULL_TURN;
    const shown = Math.min(sweep, Math.max(0, turn - (from + Math.PI / 2)));
    const colour = ctx.palette.series[index % ctx.palette.series.length] ?? ctx.palette.accent;
    if (shown >= FULL_TURN - 1e-6) {
      paths.push(circle(cx, cy, diameter / 2, colour));
    } else if (shown > 1e-6) {
      paths.push(
        `<path d="${slicePath(cx, cy, diameter / 2, from, shown)}" fill="${colour}" stroke="${ctx.palette.surface}" stroke-width="${fmt(unit * 0.3)}"/>`,
      );
    }
    from += sweep;
  }
  const legend = drawRows(
    ctx,
    legendArea,
    slices.map(
      (point) =>
        `${point.label} · ${valueText((point.value / sum) * 100, '%', ctx.language, ctx.digits)}`,
    ),
    {
      idPrefix: 'legend',
      leaderWidth: 3 * unit,
      leaderGap: 2 * unit,
      gap: unit,
      maxRowHeight: 10 * unit * typeScale(ctx),
      maxSize: 4.8 * unit * typeScale(ctx),
      minSize: MIN_TEXT_UNITS * unit,
      weight: ctx.palette.bodyWeight,
      fill: ctx.palette.text,
      vertical: 'middle',
      leader: (index, centerX, centerY) =>
        rectangle(
          {
            x: centerX - unit * 1.2,
            y: centerY - unit * 1.2,
            width: unit * 2.4,
            height: unit * 2.4,
          },
          unit * 0.5,
          ctx.palette.series[index % ctx.palette.series.length] ?? ctx.palette.accent,
        ),
    },
  );
  return [makeLayer(ctx, 'pie', SceneLayerRole.CHART, pieBox, paths.join('')), ...legend.layers];
}

function drawKind(ctx: DrawContext, area: Box, data: ChartData): SceneLayer[] {
  switch (data.kind) {
    case ChartKind.PIE:
      return drawPie(ctx, area, data);
    case ChartKind.LINE:
      return drawLine(ctx, area, data);
    case ChartKind.BAR:
      return drawBars(ctx, area, data);
  }
}

/** A chart from numbers: bars, a line or a pie. It grows as `progress` goes from 0 to 1. */
export function drawChart(ctx: DrawContext, scene: SceneInput): ScenePart {
  const data = readChart(scene.chart, ctx.warnings);
  const usable =
    data && (data.kind === ChartKind.PIE ? data.points.some((point) => point.value > 0) : true);
  if (!data || !usable) {
    ctx.warnings.add(SceneWarning.CHART_EMPTY);
    return drawText(ctx, scene);
  }
  const { heading, body } = textsOf(scene);
  const { safe, unit } = ctx.frame;
  const head = flow(
    ctx,
    safe,
    [{ ...headingBlock(ctx, heading, 8.4 * typeScale(ctx)), maxShare: 0.22 }],
    {
      vertical: 'top',
      align: TextAlign.CENTER,
    },
  );
  const note = flow(
    ctx,
    safe,
    [{ ...bodyBlock(ctx, body, 3.8 * typeScale(ctx), { gap: 0, maxShare: 0.14 }), id: 'note' }],
    { vertical: 'bottom', align: TextAlign.CENTER },
  );
  const top = head.layers.length === 0 ? safe.y : head.bottom + 2.5 * unit;
  const bottom = note.layers.length === 0 ? safe.y + safe.height : note.top - 2.5 * unit;
  const area: Box = {
    x: safe.x,
    y: top,
    width: safe.width,
    height: Math.max(unit * 10, bottom - top),
  };
  const drawn = drawKind(ctx, area, data);
  return { pictures: NO_PICTURES, layers: [...head.layers, ...drawn, ...note.layers] };
}
