import {
  BOX,
  CANVAS,
  COLORS,
  LETTER_PATTERN,
  RTL_PATTERN,
  UNBROKEN_RUN,
  WIDE_PATTERN,
} from '../constants/visual.constants';
import { ShapeKind, TextAlign } from '../enums/visual.enum';
import type { BoxArea, Scene, Shape } from '../types/visual.types';

/** Right to left when the letters mostly are. */
export function isRtl(texts: readonly string[]): boolean {
  let balance = 0;
  for (const text of texts) {
    for (const char of text) {
      if (RTL_PATTERN.test(char)) {
        balance += 1;
      } else if (LETTER_PATTERN.test(char)) {
        balance -= 1;
      }
    }
  }
  return balance > 0;
}

/** Zero-width breaks in very long tokens (URLs, identifiers) so they wrap instead of spilling. */
export function breakable(text: string): string {
  return text.replace(UNBROKEN_RUN, (run) => `${run}\u200b`);
}

/** An estimate for layout only; the emitter shrinks any text that still does not fit. */
export function textWidth(text: string, size: number): number {
  let width = 0;
  for (const char of text) {
    width += (WIDE_PATTERN.test(char) ? 1.05 : 0.6) * size;
  }
  return width;
}

export function boxSize(
  label: string,
  size: number = CANVAS.textSize,
): { width: number; height: number } {
  const wanted = textWidth(label, size) + BOX.padding * 2;
  const width = Math.min(BOX.maxWidth, Math.max(BOX.minWidth, wanted));
  const inner = width - BOX.padding * 2;
  const lines = label
    .split('\n')
    .reduce((total, part) => total + Math.max(1, Math.ceil(textWidth(part, size) / inner)), 0);
  return { width, height: lines * size * BOX.lineHeight + BOX.padding * 2 };
}

export function textShape(
  text: string,
  area: BoxArea,
  align: TextAlign = TextAlign.CENTER,
  size: number = CANVAS.textSize,
  color: string = COLORS.text,
): Shape {
  return { kind: ShapeKind.TEXT, ...area, text: breakable(text), size, align, color };
}

export function moveShape(shape: Shape, dx: number, dy: number): Shape {
  if (shape.kind === ShapeKind.LINE || shape.kind === ShapeKind.POLYGON) {
    return {
      ...shape,
      points: shape.points.map((point) => ({ x: point.x + dx, y: point.y + dy })),
    };
  }
  return { ...shape, x: shape.x + dx, y: shape.y + dy };
}

/**
 * Flip the picture for right-to-left words: order and arrows follow the reading direction. "Start" and
 * "end" stay, as the emitter reads them in that direction too.
 */
export function mirrorScene<T extends Scene>(scene: T): T {
  const shapes = scene.shapes.map((shape): Shape => {
    if (shape.kind === ShapeKind.LINE || shape.kind === ShapeKind.POLYGON) {
      const points = shape.points.map((point) => ({ x: scene.width - point.x, y: point.y }));
      return { ...shape, points };
    }
    return { ...shape, x: scene.width - shape.x - shape.width };
  });
  return { ...scene, shapes };
}

/** Put a title above and notes below the drawn area. */
export function frameScene<T extends Scene>(
  scene: T,
  title: string | undefined,
  notes: string[],
): T {
  const { margin, titleSize, noteSize } = CANVAS;
  const width = Math.max(scene.width, 320) + margin * 2;
  const inner = width - margin * 2;
  const titleLines = title === undefined ? 0 : Math.ceil(textWidth(title, titleSize) / inner);
  const titleHeight = titleLines === 0 ? 0 : titleLines * titleSize * 1.6 + margin / 2;
  const noteRow = noteSize * 2;
  const dy = margin + titleHeight;
  const shapes = scene.shapes.map((shape) => moveShape(shape, (width - scene.width) / 2, dy));
  if (title !== undefined) {
    const area = { x: margin, y: margin, width: inner, height: titleHeight - margin / 2 };
    shapes.push(textShape(title, area, TextAlign.CENTER, titleSize));
  }
  for (const [index, note] of notes.entries()) {
    const area = {
      x: margin,
      y: dy + scene.height + index * noteRow,
      width: inner,
      height: noteRow,
    };
    shapes.push(textShape(note, area, TextAlign.START, noteSize, COLORS.muted));
  }
  const height = dy + scene.height + notes.length * noteRow + margin;
  return { ...scene, width, height, shapes };
}
