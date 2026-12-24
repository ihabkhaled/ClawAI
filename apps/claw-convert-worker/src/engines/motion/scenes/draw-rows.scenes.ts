import { NO_PICTURES } from './scene-internal.constants';
import {
  FONT_SANS,
  LINE_HEIGHT_BODY,
  LINE_HEIGHT_HEADING,
  MAX_ROWS,
  MAX_STEP_ROWS,
  MIN_TEXT_UNITS,
} from './scene.constants';
import { SceneLayerRole, TextAlign } from './scene.enums';
import type {
  Box,
  DrawContext,
  FlowResult,
  SceneInput,
  SceneLayer,
  ScenePart,
} from './scene.types';
import { applyDigits } from './scene-digits.utility';
import { headingBlock, textsOf } from './scene-blocks.utility';
import {
  centreLayers,
  circle,
  fitText,
  flow,
  fmt,
  makeLayer,
  rectangle,
  startX,
  textElements,
  typeScale,
} from './scene-layout.utility';
import { drawRows, rowHeightFor } from './scene-rows.utility';
import { itemTexts } from './scene-values.utility';
import { drawText } from './draw-words.scenes';

/** Room between a panel's edge and what is written on it, in units. */
const PANEL_PAD_UNITS = 2.8;

function headOf(ctx: DrawContext, heading: string, align: TextAlign): FlowResult | undefined {
  if (heading === '') {
    return undefined;
  }
  const { safe } = ctx.frame;
  return flow(ctx, safe, [{ ...headingBlock(ctx, heading, 8.4 * typeScale(ctx)), maxShare: 0.3 }], {
    vertical: 'top',
    align,
  });
}

/** The panel a list or a row of steps sits on: the style's surface, a faint lift and a thin accent edge. */
export function panelLayer(ctx: DrawContext, id: string, box: Box): SceneLayer {
  const { unit } = ctx.frame;
  const radius = Math.max(ctx.palette.radius, 1) * unit * 1.3;
  return makeLayer(
    ctx,
    id,
    SceneLayerRole.SHAPE,
    box,
    rectangle(box, radius, ctx.palette.surface) +
      rectangle(box, radius, ctx.palette.text, 'fill-opacity="0.05"') +
      rectangle(
        box,
        radius,
        'none',
        `stroke="${ctx.palette.accent}" stroke-opacity="0.35" stroke-width="${fmt(unit * 0.25)}"`,
      ),
  );
}

/** The free area under a heading, inset by the panel's padding. */
function panelArea(ctx: DrawContext, head: FlowResult | undefined): Box {
  const { safe, unit } = ctx.frame;
  const pad = PANEL_PAD_UNITS * unit;
  const top = head && head.layers.length > 0 ? head.bottom + 3 * unit : safe.y;
  return {
    x: safe.x + pad,
    y: top + pad,
    width: safe.width - 2 * pad,
    height: safe.y + safe.height - top - 2 * pad,
  };
}

/** A panel hugging the rows that were really drawn. */
function panelFor(ctx: DrawContext, boxes: readonly Box[]): SceneLayer[] {
  const first = boxes[0];
  const last = boxes.at(-1);
  if (!first || !last) {
    return [];
  }
  const { safe, unit } = ctx.frame;
  const pad = PANEL_PAD_UNITS * unit;
  return [
    panelLayer(ctx, 'panel', {
      x: safe.x,
      y: first.y - pad,
      width: safe.width,
      height: last.y + last.height - first.y + 2 * pad,
    }),
  ];
}

/** A heading and bullet rows on a panel, the whole block centred above the captions. */
export function drawList(ctx: DrawContext, scene: SceneInput): ScenePart {
  const items = itemTexts(scene.items, ctx.warnings, MAX_ROWS);
  if (items.length === 0) {
    return drawText(ctx, scene);
  }
  const { heading } = textsOf(scene);
  const { unit } = ctx.frame;
  const k = typeScale(ctx);
  const head = headOf(ctx, heading, TextAlign.START);
  const rows = drawRows(ctx, panelArea(ctx, head), items, {
    idPrefix: 'item',
    leaderWidth: 3 * unit * k,
    leaderGap: 2.2 * unit * k,
    gap: 1.6 * unit * k,
    maxRowHeight: 14 * unit * k,
    maxSize: 5.8 * unit * k,
    minSize: MIN_TEXT_UNITS * unit,
    weight: ctx.palette.bodyWeight,
    fill: ctx.palette.text,
    vertical: 'top',
    leader: (_index, cx, cy) => circle(cx, cy, unit * 1.2 * k, ctx.palette.accent),
  });
  const layers = centreLayers(ctx, [
    ...panelFor(ctx, rows.boxes),
    ...(head?.layers ?? []),
    ...rows.layers,
  ]);
  return { pictures: NO_PICTURES, layers };
}

function numberInCircle(
  ctx: DrawContext,
  index: number,
  cx: number,
  cy: number,
  diameter: number,
): string {
  const size = diameter * 0.52;
  const disc = circle(cx, cy, diameter / 2, ctx.palette.accent);
  return `${disc}<text x="${fmt(cx)}" y="${fmt(cy + size * 0.36)}" font-family="'${FONT_SANS}'" font-size="${fmt(size)}" font-weight="${String(ctx.palette.headingWeight)}" fill="${ctx.palette.accentText}" text-anchor="middle">${applyDigits(String(index + 1), ctx.digits)}</text>`;
}

/** Numbered steps joined by a rail, on a panel. */
export function drawSteps(ctx: DrawContext, scene: SceneInput): ScenePart {
  const items = itemTexts(scene.items, ctx.warnings, MAX_STEP_ROWS);
  if (items.length === 0) {
    return drawText(ctx, scene);
  }
  const { heading } = textsOf(scene);
  const { unit } = ctx.frame;
  const k = typeScale(ctx);
  const head = headOf(ctx, heading, TextAlign.START);
  const area = panelArea(ctx, head);
  const gap = 2 * unit * k;
  // Never under one line, so the number's circle keeps a real size in a crowded frame.
  const rowHeight = Math.max(
    MIN_TEXT_UNITS * unit * LINE_HEIGHT_BODY,
    rowHeightFor(area, items.length, 15 * unit * k, gap),
  );
  const diameter = Math.min(rowHeight * 0.8, 8 * unit * k);
  const rows = drawRows(ctx, area, items, {
    idPrefix: 'step',
    leaderWidth: diameter,
    leaderGap: 2.4 * unit * k,
    gap,
    maxRowHeight: 15 * unit * k,
    maxSize: 5.6 * unit * k,
    minSize: MIN_TEXT_UNITS * unit,
    weight: ctx.palette.bodyWeight,
    fill: ctx.palette.text,
    vertical: 'top',
    leader: (index, cx, cy) => numberInCircle(ctx, index, cx, cy, diameter),
  });
  const first = rows.boxes[0];
  const last = rows.boxes.at(-1);
  const rail: SceneLayer[] = [];
  if (first && last && rows.boxes.length > 1) {
    const x = startX(ctx, area, 0, diameter) + diameter / 2;
    const y1 = first.y + first.height / 2;
    const y2 = last.y + last.height / 2;
    rail.push(
      makeLayer(
        ctx,
        'rail',
        SceneLayerRole.SHAPE,
        { x: x - unit * 0.3, y: y1, width: unit * 0.6, height: y2 - y1 },
        `<line x1="${fmt(x)}" y1="${fmt(y1)}" x2="${fmt(x)}" y2="${fmt(y2)}" stroke="${ctx.palette.accent}" stroke-opacity="0.35" stroke-width="${fmt(unit * 0.6)}"/>`,
      ),
    );
  }
  const layers = centreLayers(ctx, [
    ...panelFor(ctx, rows.boxes),
    ...(head?.layers ?? []),
    ...rail,
    ...rows.layers,
  ]);
  return { pictures: NO_PICTURES, layers };
}

function column(
  ctx: DrawContext,
  index: number,
  card: Box,
  title: string,
  rowsText: readonly string[],
): SceneLayer[] {
  const { unit } = ctx.frame;
  const k = typeScale(ctx);
  const pad = 2.8 * unit;
  const inner: Box = {
    x: card.x + pad,
    y: card.y + pad,
    width: card.width - 2 * pad,
    height: card.height - 2 * pad,
  };
  const fitted = fitText(
    ctx,
    title,
    { width: inner.width, height: inner.height * 0.3 },
    {
      maxSize: 6.4 * unit * k,
      minSize: MIN_TEXT_UNITS * unit,
      weight: ctx.palette.headingWeight,
      lineHeight: LINE_HEIGHT_HEADING,
      mono: ctx.palette.mono,
    },
  );
  const titleHeight = fitted.height;
  const cardLayer = makeLayer(
    ctx,
    `column-${String(index)}`,
    SceneLayerRole.SHAPE,
    card,
    panelBody(ctx, card) +
      textElements(
        ctx,
        fitted,
        { x: inner.x, y: inner.y, width: inner.width },
        {
          weight: ctx.palette.headingWeight,
          fill: ctx.palette.accent,
          align: TextAlign.START,
          mono: ctx.palette.mono,
        },
      ),
  );
  const rowArea: Box = {
    x: inner.x,
    y: inner.y + titleHeight + 2 * unit,
    width: inner.width,
    height: inner.height - titleHeight - 2 * unit,
  };
  const rows = drawRows(ctx, rowArea, rowsText, {
    idPrefix: `column-${String(index)}-row`,
    leaderWidth: 2.4 * unit * k,
    leaderGap: 1.8 * unit * k,
    gap: unit * k,
    maxRowHeight: 11 * unit * k,
    maxSize: 4.8 * unit * k,
    minSize: MIN_TEXT_UNITS * unit,
    weight: ctx.palette.bodyWeight,
    fill: ctx.palette.text,
    vertical: 'top',
    leader: (_i, cx, cy) => circle(cx, cy, unit * 0.9 * k, ctx.palette.accent),
  });
  return [cardLayer, ...rows.layers];
}

function panelBody(ctx: DrawContext, box: Box): string {
  const { unit } = ctx.frame;
  const radius = Math.max(ctx.palette.radius, 1) * unit * 1.3;
  return (
    rectangle(box, radius, ctx.palette.surface) +
    rectangle(box, radius, ctx.palette.text, 'fill-opacity="0.05"') +
    rectangle(
      box,
      radius,
      'none',
      `stroke="${ctx.palette.accent}" stroke-opacity="0.5" stroke-width="${fmt(unit * 0.3)}"`,
    )
  );
}

/**
 * Two columns. Items are split in half: the first of each half is the column's title, the rest are its rows.
 * Fewer than two items is drawn as a list.
 */
export function drawCompare(ctx: DrawContext, scene: SceneInput): ScenePart {
  const items = itemTexts(scene.items, ctx.warnings, 2 * MAX_STEP_ROWS);
  if (items.length < 2) {
    return drawList(ctx, scene);
  }
  const { heading } = textsOf(scene);
  const { unit, safe } = ctx.frame;
  const k = typeScale(ctx);
  const head = headOf(ctx, heading, TextAlign.CENTER);
  const top = head && head.layers.length > 0 ? head.bottom + 3 * unit : safe.y;
  const area: Box = { x: safe.x, y: top, width: safe.width, height: safe.y + safe.height - top };
  const half = Math.ceil(items.length / 2);
  const halves = [items.slice(0, half), items.slice(half)];
  const wide = ctx.frame.width >= ctx.frame.height * 1.15;
  const cardHeight = Math.min(
    wide ? area.height : (area.height - 3 * unit) / 2,
    2 * 2.8 * unit + 10 * unit * k + Math.max(1, half - 1) * 12.5 * unit * k,
  );
  const gap = 3 * unit;
  const layers: SceneLayer[] = [];
  for (const [index, part] of halves.entries()) {
    const [title = '', ...rest] = part;
    const card: Box = wide
      ? {
          x: startX(ctx, area, index * ((area.width - gap) / 2 + gap), (area.width - gap) / 2),
          y: area.y,
          width: (area.width - gap) / 2,
          height: cardHeight,
        }
      : {
          x: area.x,
          y: area.y + index * (cardHeight + gap),
          width: area.width,
          height: cardHeight,
        };
    layers.push(...column(ctx, index, card, title, rest));
  }
  return { pictures: NO_PICTURES, layers: centreLayers(ctx, [...(head?.layers ?? []), ...layers]) };
}
