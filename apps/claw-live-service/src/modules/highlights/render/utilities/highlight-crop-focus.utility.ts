import {
  HIGHLIGHT_FOCUS_CENTRE_BIAS,
  HIGHLIGHT_FOCUS_FRAME_BYTES,
  HIGHLIGHT_FOCUS_HEIGHT,
  HIGHLIGHT_FOCUS_MOTION_WEIGHT,
  HIGHLIGHT_FOCUS_WIDTH,
} from '../constants/highlight-focus.constants';
import type { HighlightCropFocus } from '../types/highlight-render.types';

/** How busy one pixel is: its edges, and how much it changed since the frame before. */
function pixelEnergy(frames: Buffer, offset: number, x: number, y: number): number {
  const value = frames.readUInt8(offset);
  const right = x + 1 < HIGHLIGHT_FOCUS_WIDTH ? frames.readUInt8(offset + 1) : value;
  const below =
    y + 1 < HIGHLIGHT_FOCUS_HEIGHT ? frames.readUInt8(offset + HIGHLIGHT_FOCUS_WIDTH) : value;
  const before =
    offset >= HIGHLIGHT_FOCUS_FRAME_BYTES
      ? frames.readUInt8(offset - HIGHLIGHT_FOCUS_FRAME_BYTES)
      : value;
  return (
    Math.abs(right - value) +
    Math.abs(below - value) +
    Math.abs(value - before) * HIGHLIGHT_FOCUS_MOTION_WEIGHT
  );
}

/** The window of `share` of the line holding the most energy, a little biased to the middle. */
function bestPosition(energy: readonly number[], share: number): number {
  const size = Math.min(energy.length, Math.max(1, Math.round(share * energy.length)));
  const room = energy.length - size;
  if (room === 0 || energy.every((value) => value === 0)) return 0.5;
  let best = { position: 0.5, score: -1 };
  for (let start = 0; start <= room; start += 1) {
    const position = start / room;
    const inside = energy.slice(start, start + size).reduce((sum, value) => sum + value, 0);
    const fromCentre = Math.abs(position - 0.5);
    const score = inside * (1 - HIGHLIGHT_FOCUS_CENTRE_BIAS * fromCentre * 2);
    const closer = score === best.score && fromCentre < Math.abs(best.position - 0.5);
    if (score > best.score || closer) best = { position, score };
  }
  return best.position;
}

/**
 * Where to cut a `sourceAspect` picture down to `outputAspect`, from raw grey sample frames. One
 * position for the whole clip, so the picture never jumps. Without a whole frame it is the middle.
 */
export function highlightCropFocus(
  frames: Buffer,
  sourceAspect: number,
  outputAspect: number,
): HighlightCropFocus {
  const count = Math.floor(frames.length / HIGHLIGHT_FOCUS_FRAME_BYTES);
  const columns = Array.from({ length: HIGHLIGHT_FOCUS_WIDTH }, () => [] as number[]);
  const rows = Array.from({ length: HIGHLIGHT_FOCUS_HEIGHT }, () => [] as number[]);
  for (let frame = 0; frame < count; frame += 1) {
    for (let y = 0; y < HIGHLIGHT_FOCUS_HEIGHT; y += 1) {
      for (let x = 0; x < HIGHLIGHT_FOCUS_WIDTH; x += 1) {
        const offset = frame * HIGHLIGHT_FOCUS_FRAME_BYTES + y * HIGHLIGHT_FOCUS_WIDTH + x;
        const energy = pixelEnergy(frames, offset, x, y);
        columns.at(x)?.push(energy);
        rows.at(y)?.push(energy);
      }
    }
  }
  const total = (values: number[]): number => values.reduce((sum, value) => sum + value, 0);
  return {
    x: bestPosition(columns.map(total), outputAspect / sourceAspect),
    y: bestPosition(rows.map(total), sourceAspect / outputAspect),
  };
}
