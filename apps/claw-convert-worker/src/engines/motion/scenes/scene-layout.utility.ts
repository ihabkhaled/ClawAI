/* oxlint-disable security/detect-object-injection -- indexes are positions inside lists this file sized itself; keys come from closed tables */
import {
  FRAME_ROUNDING,
  MAX_FRAME_EDGE,
  MAX_RESERVE_SHARE,
  MIN_FRAME_EDGE,
  SQUARE_RATIO,
  TALL_RATIO,
  TYPE_SCALE,
} from './scene-internal.constants';
import {
  ASCENT,
  ELLIPSIS,
  FRAME_LONG_SIDE_RATIO,
  FRAME_UNITS,
  MARGIN_UNITS,
  SHRINK_STEP,
} from './scene.constants';
import { SceneLayerRole, SceneWarning, TextAlign } from './scene.enums';
import type {
  Box,
  DrawContext,
  FitOptions,
  FittedText,
  FlowBlock,
  FlowResult,
  Frame,
  SceneContext,
  SceneLayer,
  SceneShape,
  Size,
  TextStyle,
  Vertical,
} from './scene.types';
import {
  ellipsize,
  escapeXml,
  fontFamily,
  isRtlText,
  measureText,
  mixesScripts,
  scriptsIn,
  wrapText,
} from './scene-text.utility';

export function fmt(value: number): string {
  return Number.isFinite(value) ? String(Math.round(value * 100) / 100) : '0';
}

function even(value: number): number {
  return FRAME_ROUNDING * Math.round(value / FRAME_ROUNDING);
}

/** 16:9 and 9:16 name the long side by the short one (720 gives 1280 by 720), 1:1 is square. Even sizes, as h264 needs. */
export function frameSize(shape: SceneShape, height: number): Size {
  const short = even(Math.min(MAX_FRAME_EDGE, Math.max(MIN_FRAME_EDGE, height)));
  const long = even(short * FRAME_LONG_SIDE_RATIO);
  if (shape === '16:9') {
    return { width: long, height: short };
  }
  return shape === '9:16' ? { width: short, height: long } : { width: short, height: short };
}

export function frameOf(context: SceneContext): Frame {
  const size =
    context.frame && context.frame.width > 0 && context.frame.height > 0
      ? context.frame
      : frameSize(context.shape, context.height);
  const unit = Math.min(size.width, size.height) / FRAME_UNITS;
  const margin = unit * MARGIN_UNITS;
  const reserve = Math.min(
    Math.max(0, context.bottomReserve ?? 0),
    size.height * MAX_RESERVE_SHARE,
  );
  return {
    ...size,
    unit,
    margin,
    safe: {
      x: margin,
      y: margin,
      width: size.width - 2 * margin,
      height: size.height - 2 * margin - reserve,
    },
  };
}

/** Type and rows are bigger in tall and square frames, where there is more room than a 16:9 drawing assumes. */
export function typeScale(ctx: DrawContext): number {
  const ratio = ctx.frame.height / ctx.frame.width;
  if (ratio >= TALL_RATIO) {
    return TYPE_SCALE.tall;
  }
  return ratio >= SQUARE_RATIO ? TYPE_SCALE.square : TYPE_SCALE.wide;
}

/** The layers moved down by `dy` pixels (up when negative), content and box together. */
export function shiftLayers(layers: readonly SceneLayer[], dy: number): SceneLayer[] {
  if (Math.abs(dy) < 1) {
    return [...layers];
  }
  return layers.map((layer) => ({
    ...layer,
    box: { ...layer.box, y: layer.box.y + dy },
    svg: layer.svg
      .replace(/^(<svg[^>]*>)/u, `$1<g transform="translate(0 ${fmt(dy)})">`)
      .replace(/<\/svg>$/u, '</g></svg>'),
  }));
}

/** One block of layers moved so that it sits in the middle of the free area above the captions. */
export function centreLayers(ctx: DrawContext, layers: readonly SceneLayer[]): SceneLayer[] {
  if (layers.length === 0) {
    return [];
  }
  const top = Math.min(...layers.map((layer) => layer.box.y));
  const bottom = Math.max(...layers.map((layer) => layer.box.y + layer.box.height));
  const { safe } = ctx.frame;
  const dy = safe.y + (safe.height - (bottom - top)) / 2 - top;
  return shiftLayers(layers, dy);
}

/** The left edge of a piece `offset` from the reading start of `area`, mirrored in right-to-left. */
export function startX(ctx: DrawContext, area: Box, offset: number, width: number): number {
  return ctx.rtl ? area.x + area.width - offset - width : area.x + offset;
}

export function svgDocument(frame: Size, body: string, defs = ''): string {
  const { width, height } = frame;
  const head = defs === '' ? '' : `<defs>${defs}</defs>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(width)}" height="${fmt(height)}" viewBox="0 0 ${fmt(width)} ${fmt(height)}">${head}${body}</svg>`;
}

export function makeLayer(
  ctx: DrawContext,
  id: string,
  role: SceneLayerRole,
  box: Box,
  body: string,
  defs = '',
): SceneLayer {
  return { id, role, box, svg: svgDocument(ctx.frame, body, defs) };
}

export function rectangle(box: Box, radius: number, fill: string, extra = ''): string {
  const round = radius > 0 ? ` rx="${fmt(radius)}" ry="${fmt(radius)}"` : '';
  return `<rect x="${fmt(box.x)}" y="${fmt(box.y)}" width="${fmt(box.width)}" height="${fmt(box.height)}"${round} fill="${fill}"${extra === '' ? '' : ` ${extra}`}/>`;
}

export function circle(cx: number, cy: number, radius: number, fill: string, extra = ''): string {
  return `<circle cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(radius)}" fill="${fill}"${extra === '' ? '' : ` ${extra}`}/>`;
}

function build(
  ctx: DrawContext,
  text: string,
  lines: readonly string[],
  size: number,
  lineHeight: number,
): FittedText {
  const scripts = scriptsIn(text);
  ctx.smallest.value = Math.min(ctx.smallest.value, size);
  if (lines.some((line) => mixesScripts(line))) {
    ctx.shaped.value = true;
    ctx.warnings.add(SceneWarning.MIXED_SCRIPT);
  }
  return {
    lines,
    size,
    lineHeight,
    height: lines.length * size * lineHeight,
    rtl: isRtlText(text, ctx.language),
    scripts,
  };
}

/** The biggest size, down to a floor, at which the text fits the box; below the floor the end is cut with an ellipsis. */
export function fitText(
  ctx: DrawContext,
  text: string,
  box: Size,
  options: FitOptions,
): FittedText {
  const { minSize, weight, lineHeight } = options;
  const mono = options.mono ?? false;
  let size = Math.max(minSize, options.maxSize);
  for (;;) {
    const lines = wrapText(text, box.width, size, weight, ctx.language, mono);
    if (
      lines.length * size * lineHeight <= box.height &&
      (!options.singleLine || lines.length <= 1)
    ) {
      return build(ctx, text, lines, size, lineHeight);
    }
    if (size <= minSize) {
      ctx.warnings.add(SceneWarning.TEXT_SHRUNK);
      const room = Math.max(1, Math.floor(box.height / (size * lineHeight)));
      const kept = lines.slice(0, room);
      if (kept.length < lines.length) {
        ctx.warnings.add(SceneWarning.TEXT_CUT);
        const last = kept.pop() ?? '';
        kept.push(last.endsWith(ELLIPSIS) ? last : ellipsize(last, box.width, size, weight, mono));
      }
      return build(ctx, text, kept, size, lineHeight);
    }
    size = Math.max(minSize, size * SHRINK_STEP);
  }
}

/** One line of a known size, for a label the caller placed itself. */
export function plainLine(text: string, size: number, lineHeight: number): FittedText {
  return {
    lines: [text],
    size,
    lineHeight,
    height: size * lineHeight,
    rtl: false,
    scripts: scriptsIn(text),
  };
}

function physicalAlign(rtl: boolean, align: TextAlign): TextAlign {
  if (align === TextAlign.CENTER) {
    return TextAlign.CENTER;
  }
  const startOnLeft = !rtl;
  return (align === TextAlign.START) === startOnLeft ? TextAlign.START : TextAlign.END;
}

function verticalOffset(vertical: Vertical, free: number): number {
  if (vertical === 'top') {
    return 0;
  }
  return vertical === 'middle' ? free / 2 : free;
}

export function lineWidth(fitted: FittedText, weight: number): number {
  return Math.max(0, ...fitted.lines.map((line) => measureText(line, fitted.size, weight)));
}

/**
 * The `<text>` lines of a fitted block. Alignment follows the scene's direction. The frames are drawn by
 * librsvg (through sharp), where `text-anchor` is logical: on a right-to-left line `start` is the right edge and
 * `end` the left one, so the anchor is flipped for such a line (checked on real Noto Arabic in the worker image).
 */
export function textElements(
  ctx: DrawContext,
  fitted: FittedText,
  area: { x: number; y: number; width: number },
  style: TextStyle,
  serif = ctx.palette.serif,
): string {
  const family = fontFamily(fitted.scripts, ctx.language, serif, style.mono);
  const align = physicalAlign(ctx.rtl, style.align);
  const onLeft = fitted.rtl ? 'end' : 'start';
  const onRight = fitted.rtl ? 'start' : 'end';
  const anchor = {
    [TextAlign.START]: onLeft,
    [TextAlign.CENTER]: 'middle',
    [TextAlign.END]: onRight,
  }[align];
  const x = {
    [TextAlign.START]: area.x,
    [TextAlign.CENTER]: area.x + area.width / 2,
    [TextAlign.END]: area.x + area.width,
  }[align];
  const lineHeight = fitted.size * fitted.lineHeight;
  const opacity = style.opacity === undefined ? '' : ` fill-opacity="${fmt(style.opacity)}"`;
  const direction = fitted.rtl ? ' direction="rtl"' : '';
  return fitted.lines
    .map((line, index) =>
      line === ''
        ? ''
        : `<text x="${fmt(x)}" y="${fmt(area.y + index * lineHeight + (lineHeight - fitted.size) / 2 + ASCENT * fitted.size)}" font-family="${family}" font-size="${fmt(fitted.size)}" font-weight="${String(style.weight)}" fill="${style.fill}"${opacity} text-anchor="${anchor}"${direction}>${escapeXml(line)}</text>`,
    )
    .join('');
}

/** Stacks text blocks in an area, each in its own layer, and places the stack as a whole. */
export function flow(
  ctx: DrawContext,
  area: Box,
  blocks: readonly FlowBlock[],
  placing: { vertical: Vertical; align: TextAlign },
): FlowResult {
  const fits: { block: FlowBlock; fitted: FittedText; gap: number }[] = [];
  let used = 0;
  for (const block of blocks) {
    if (block.text === '') {
      continue;
    }
    const gap = fits.length === 0 ? 0 : (block.gap ?? 0);
    const room = Math.min(area.height - used - gap, area.height * block.maxShare);
    if (room < block.minSize * block.lineHeight) {
      ctx.warnings.add(SceneWarning.TEXT_CUT);
      continue;
    }
    const fitted = fitText(ctx, block.text, { width: area.width, height: room }, block);
    fits.push({ block, fitted, gap });
    used += gap + fitted.height;
  }
  const free = Math.max(0, area.height - used);
  const top = area.y + verticalOffset(placing.vertical, free);
  let cursor = top;
  const layers: SceneLayer[] = [];
  for (const { block, fitted, gap } of fits) {
    cursor += gap;
    const weight = block.weight;
    const body = textElements(
      ctx,
      fitted,
      { x: area.x, y: cursor, width: area.width },
      {
        weight,
        fill: block.fill,
        align: placing.align,
        ...(block.mono === true ? { mono: true } : {}),
        ...(block.opacity === undefined ? {} : { opacity: block.opacity }),
      },
    );
    layers.push(
      makeLayer(
        ctx,
        block.id,
        SceneLayerRole.TEXT,
        { x: area.x, y: cursor, width: area.width, height: fitted.height },
        body,
      ),
    );
    cursor += fitted.height;
  }
  return { layers, top, bottom: cursor };
}
