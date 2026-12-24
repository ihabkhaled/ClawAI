import { NO_PICTURES } from './scene-internal.constants';
import { FONT_SANS, FONT_SERIF, LINE_HEIGHT_HEADING } from './scene.constants';
import { SceneLayerRole, TextAlign } from './scene.enums';
import type { DrawContext, SceneInput, ScenePart } from './scene.types';
import { bodyBlock, headingBlock, textsOf } from './scene-blocks.utility';
import { applyDigits } from './scene-digits.utility';
import {
  fitText,
  flow,
  fmt,
  makeLayer,
  rectangle,
  startX,
  typeScale,
} from './scene-layout.utility';
import { countedNumber } from './scene-values.utility';

function accentBar(ctx: DrawContext, y: number, align: TextAlign): ScenePart['layers'][number] {
  const { unit, safe } = ctx.frame;
  const width = 12 * unit;
  const x =
    align === TextAlign.CENTER ? safe.x + (safe.width - width) / 2 : startX(ctx, safe, 0, width);
  const box = { x, y, width, height: unit * 1.1 };
  return makeLayer(
    ctx,
    'accent',
    SceneLayerRole.SHAPE,
    box,
    rectangle(box, unit * 0.55, ctx.palette.accent),
  );
}

/** A heading in the middle of the frame with a smaller line under it. */
export function drawTitle(ctx: DrawContext, scene: SceneInput): ScenePart {
  const { heading, body } = textsOf(scene);
  const main = heading === '' ? body : heading;
  const sub = heading === '' ? '' : body;
  const { unit, safe } = ctx.frame;
  const k = typeScale(ctx);
  const placed = flow(
    ctx,
    safe,
    [headingBlock(ctx, main, 12.5 * k), bodyBlock(ctx, sub, 4.6 * k)],
    {
      vertical: 'middle',
      align: TextAlign.CENTER,
    },
  );
  const bar = accentBar(ctx, Math.max(0, placed.top - 3.8 * unit), TextAlign.CENTER);
  return { pictures: NO_PICTURES, layers: main === '' ? [] : [bar, ...placed.layers] };
}

/** The closing card: a bigger heading and the rule under it. */
export function drawEnd(ctx: DrawContext, scene: SceneInput): ScenePart {
  const { heading, body } = textsOf(scene);
  const main = heading === '' ? body : heading;
  const sub = heading === '' ? '' : body;
  const { unit, safe } = ctx.frame;
  const k = typeScale(ctx);
  const placed = flow(
    ctx,
    safe,
    [headingBlock(ctx, main, 14.5 * k), bodyBlock(ctx, sub, 4.6 * k)],
    { vertical: 'middle', align: TextAlign.CENTER },
  );
  const bar = accentBar(
    ctx,
    Math.min(ctx.frame.height - 2 * unit, placed.bottom + 3.2 * unit),
    TextAlign.CENTER,
  );
  return { pictures: NO_PICTURES, layers: main === '' ? [] : [...placed.layers, bar] };
}

/** A heading and a paragraph, read from the start side. */
export function drawText(ctx: DrawContext, scene: SceneInput): ScenePart {
  const { heading, body } = textsOf(scene);
  const { unit, safe } = ctx.frame;
  const k = typeScale(ctx);
  const blocks =
    heading === ''
      ? [bodyBlock(ctx, body, 7 * k, { fill: ctx.palette.text, gap: 0, maxShare: 1 })]
      : [headingBlock(ctx, heading, 9.6 * k), bodyBlock(ctx, body, 5 * k, { gap: 3 * unit })];
  const placed = flow(ctx, safe, blocks, { vertical: 'middle', align: TextAlign.START });
  const bar = accentBar(ctx, Math.max(0, placed.top - 3.8 * unit), TextAlign.START);
  return {
    pictures: NO_PICTURES,
    layers: placed.layers.length === 0 ? [] : [bar, ...placed.layers],
  };
}

/** A quotation: the quote is the body, the heading names who said it. */
export function drawQuote(ctx: DrawContext, scene: SceneInput): ScenePart {
  const { heading, body } = textsOf(scene);
  const quote = body === '' ? heading : body;
  const author = body === '' ? '' : heading;
  const { unit, safe } = ctx.frame;
  const k = typeScale(ctx);
  const markSize = 16 * unit * Math.min(k, 1.25);
  const area = {
    x: safe.x,
    y: safe.y + markSize * 0.4,
    width: safe.width,
    height: safe.height - markSize * 0.4,
  };
  const placed = flow(
    ctx,
    area,
    [
      {
        ...bodyBlock(ctx, quote, 7.4 * k, { fill: ctx.palette.text, gap: 0, maxShare: 0.85 }),
        id: 'quote',
      },
      {
        ...bodyBlock(ctx, author === '' ? '' : `\u2014 ${author}`, 4.4 * k, {
          gap: 3 * unit,
          maxShare: 0.3,
        }),
        id: 'author',
        weight: ctx.palette.headingWeight,
        fill: ctx.palette.accent,
      },
    ],
    { vertical: 'middle', align: TextAlign.CENTER },
  );
  const markTop = Math.max(safe.y, placed.top - markSize * 0.5);
  const mark = makeLayer(
    ctx,
    'mark',
    SceneLayerRole.SHAPE,
    { x: safe.x, y: markTop, width: safe.width, height: markSize * 0.6 },
    `<text x="${fmt(safe.x + safe.width / 2)}" y="${fmt(markTop + markSize * 0.78)}" font-family="'${FONT_SERIF}', '${FONT_SANS}'" font-size="${fmt(markSize)}" font-weight="700" fill="${ctx.palette.accent}" text-anchor="middle">\u201C</text>`,
  );
  return { pictures: NO_PICTURES, layers: quote === '' ? [] : [mark, ...placed.layers] };
}

/** One big figure with a label above and a note below. It counts up as `progress` grows. */
export function drawNumber(ctx: DrawContext, scene: SceneInput): ScenePart {
  const { heading, body } = textsOf(scene);
  const { unit, safe } = ctx.frame;
  const k = typeScale(ctx);
  const counted = countedNumber(scene.value, ctx.language, ctx.progress);
  const text = applyDigits(counted.text, ctx.digits);
  const final = applyDigits(counted.final, ctx.digits);
  if (final === '') {
    return drawTitle(ctx, scene);
  }
  const bigFit = {
    maxSize: 30 * unit,
    minSize: 6 * unit,
    weight: ctx.palette.headingWeight,
    mono: ctx.palette.mono,
    lineHeight: LINE_HEIGHT_HEADING,
    singleLine: true,
  };
  const size = fitText(ctx, final, { width: safe.width, height: safe.height * 0.5 }, bigFit).size;
  const placed = flow(
    ctx,
    safe,
    [
      { ...bodyBlock(ctx, heading, 5 * k, { gap: 0, maxShare: 0.2 }), id: 'label' },
      {
        ...bigFit,
        id: 'number',
        text,
        maxSize: size,
        minSize: size,
        fill: ctx.palette.accent,
        maxShare: 0.6,
        gap: 2 * unit,
      },
      { ...bodyBlock(ctx, body, 4.8 * k, { gap: 2.4 * unit, maxShare: 0.3 }), id: 'note' },
    ],
    { vertical: 'middle', align: TextAlign.CENTER },
  );
  return { pictures: NO_PICTURES, layers: placed.layers };
}
