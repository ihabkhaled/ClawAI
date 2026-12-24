import { LINE_HEIGHT_BODY } from './scene.constants';
import { SceneLayerRole, SceneWarning, TextAlign } from './scene.enums';
import type {
  Box,
  DrawContext,
  FittedText,
  RowsOptions,
  RowsResult,
  SceneLayer,
} from './scene.types';
import { fitText, makeLayer, startX, textElements } from './scene-layout.utility';

export function rowHeightFor(area: Box, count: number, maxRowHeight: number, gap: number): number {
  return Math.min(maxRowHeight, (area.height - gap * Math.max(0, count - 1)) / Math.max(1, count));
}

/** Equal rows, each with a leader (bullet or number) and its text, all in one size so the list reads as one. */
export function drawRows(
  ctx: DrawContext,
  area: Box,
  texts: readonly string[],
  options: RowsOptions,
): RowsResult {
  // A row is never lower than one line of the smallest type: the gap closes first, then rows are left out.
  const line = options.minSize * LINE_HEIGHT_BODY;
  const count = Math.min(texts.length, Math.max(1, Math.floor(area.height / line)));
  if (count < texts.length) {
    ctx.warnings.add(SceneWarning.TEXT_CUT);
  }
  const shown = texts.slice(0, count);
  const spare = Math.max(0, area.height - line * count);
  const gap = count > 1 ? Math.min(options.gap, spare / (count - 1)) : 0;
  const rowHeight = Math.max(line, rowHeightFor(area, count, options.maxRowHeight, gap));
  const textWidth = Math.max(1, area.width - options.leaderWidth - options.leaderGap);
  const room = { width: textWidth, height: rowHeight };
  const fit = {
    maxSize: options.maxSize,
    minSize: options.minSize,
    weight: options.weight,
    lineHeight: LINE_HEIGHT_BODY,
  };
  const size = Math.min(
    options.maxSize,
    ...shown.map((text) => fitText(ctx, text, room, fit).size),
  );
  const fits: FittedText[] = shown.map((text) =>
    fitText(ctx, text, room, { ...fit, maxSize: size, minSize: size }),
  );
  const total = rowHeight * count + gap * Math.max(0, count - 1);
  const first =
    options.vertical === 'top' ? area.y : area.y + Math.max(0, (area.height - total) / 2);
  const layers: SceneLayer[] = [];
  const boxes: Box[] = [];
  for (const [index, fitted] of fits.entries()) {
    const top = first + index * (rowHeight + gap);
    const box: Box = { x: area.x, y: top, width: area.width, height: rowHeight };
    const leaderLeft = startX(ctx, area, 0, options.leaderWidth);
    const leader = options.leader(
      index,
      leaderLeft + options.leaderWidth / 2,
      top + rowHeight / 2,
      rowHeight,
    );
    const text = textElements(
      ctx,
      fitted,
      {
        x: startX(ctx, area, options.leaderWidth + options.leaderGap, textWidth),
        y: top + (rowHeight - fitted.height) / 2,
        width: textWidth,
      },
      { weight: options.weight, fill: options.fill, align: TextAlign.START },
    );
    layers.push(
      makeLayer(
        ctx,
        `${options.idPrefix}-${String(index)}`,
        SceneLayerRole.TEXT,
        box,
        leader + text,
      ),
    );
    boxes.push(box);
  }
  return { layers, boxes, size };
}
