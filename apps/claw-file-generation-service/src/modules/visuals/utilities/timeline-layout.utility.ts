import { CANVAS, COLORS, PALETTE } from '../constants/visual.constants';
import { ShapeKind, TextAlign } from '../enums/visual.enum';
import type { LaidOutScene, Shape, TimelineSpec } from '../types/visual.types';
import { boxSize, textShape } from './scene.utility';

/** One vertical line, dates on one side and what happened on the other, in the order given. */
export function layoutTimeline(spec: TimelineSpec): LaidOutScene {
  const dateWidth = 130;
  const cardWidth = 380;
  const axis = dateWidth + CANVAS.gap / 2;
  const cardX = axis + CANVAS.gap / 2;
  const shapes: Shape[] = [];
  const centres: number[] = [];
  let top = 0;
  for (const [index, event] of spec.events.entries()) {
    const card = boxSize(event.label);
    // The box estimate assumes a narrow box; a card is about twice as wide.
    const height = Math.max(card.height / 1.6, boxSize(event.when).height) + 6;
    const color = spec.color ?? PALETTE[index % PALETTE.length] ?? COLORS.nodeStroke;
    const area = { x: cardX, y: top, width: cardWidth, height };
    const inner = { x: cardX + 8, y: top + 2, width: cardWidth - 16, height: height - 4 };
    const middle = top + height / 2;
    shapes.push(
      { kind: ShapeKind.RECT, ...area, fill: COLORS.nodeFill, stroke: color, radius: 4 },
      textShape(event.label, inner, TextAlign.START),
      textShape(event.when, { x: 0, y: top, width: dateWidth, height }, TextAlign.END),
      { kind: ShapeKind.ELLIPSE, x: axis - 5, y: middle - 5, width: 10, height: 10, fill: color },
    );
    centres.push(middle);
    top += height + CANVAS.gap / 3;
  }
  const points = [
    { x: axis, y: centres[0] ?? 0 },
    { x: axis, y: centres.at(-1) ?? 0 },
  ];
  shapes.unshift({ kind: ShapeKind.LINE, points, stroke: COLORS.line, width: 2 });
  return { width: cardX + cardWidth, height: top, shapes, items: spec.events.length };
}
