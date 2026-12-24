import { LINE_HEIGHT_BODY } from './scene.constants';
import { SceneLayerRole, TextAlign } from './scene.enums';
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
  const rowHeight = rowHeightFor(area, texts.length, options.maxRowHeight, options.gap);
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
    ...texts.map((text) => fitText(ctx, text, room, fit).size),
  );
  const fits: FittedText[] = texts.map((text) =>
    fitText(ctx, text, room, { ...fit, maxSize: size, minSize: size }),
  );
  const total = rowHeight * texts.length + options.gap * Math.max(0, texts.length - 1);
  const first =
    options.vertical === 'top' ? area.y : area.y + Math.max(0, (area.height - total) / 2);
  const layers: SceneLayer[] = [];
  const boxes: Box[] = [];
  for (const [index, fitted] of fits.entries()) {
    const top = first + index * (rowHeight + options.gap);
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
