import { FileErrorCode, type FileOp, FileOpType } from '@claw/shared-types';

import { longSide } from '../video/utilities/video-filter.utility';
import { failedCheck, overLimit, refuse } from '../video/utilities/video-refusal.utility';
import { MIN_SIDE, SLIDESHOW_OPS } from './slideshow.constants';
import type { Canvas, SlideshowContext, SlideshowInput, SlideshowPlan } from './slideshow.types';

function isSeconds(value: number | undefined): boolean {
  return value === undefined || (Number.isFinite(value) && value >= 0);
}

function isSide(value: number | undefined): boolean {
  return value === undefined || (Number.isInteger(value) && value > 0);
}

/** The contract is only compile-time, so every number used later is checked here. */
function isValid(op: FileOp): boolean {
  if (op.type === FileOpType.TRIM) {
    return isSeconds(op.startSec) && isSeconds(op.endSec);
  }
  if (op.type === FileOpType.RESIZE) {
    const given = op.width !== undefined || op.height !== undefined;
    return given && isSide(op.width) && isSide(op.height);
  }
  return true;
}

export function toSlideshowPlan(ops: readonly FileOp[]): SlideshowPlan {
  const plan = new Map<FileOpType, FileOp>();
  for (const op of ops) {
    if (!SLIDESHOW_OPS.has(op.type)) {
      refuse(FileErrorCode.UNSUPPORTED_FORMAT);
    }
    if (plan.has(op.type) || !isValid(op)) {
      failedCheck(op.type);
    }
    plan.set(op.type, op);
  }
  return Object.fromEntries(plan) as SlideshowPlan;
}

/** `order` holds 1-based positions among all inputs and names every picture exactly once. */
export function pictureOrder(
  pictures: readonly SlideshowInput[],
  order: readonly number[] | undefined,
): SlideshowInput[] {
  if (order === undefined) {
    return [...pictures];
  }
  const byPosition = new Map(pictures.map((picture) => [picture.index + 1, picture]));
  const picked = order.flatMap((position) => byPosition.get(position) ?? []);
  if (picked.length !== pictures.length || new Set(order).size !== pictures.length) {
    failedCheck('order');
  }
  return picked;
}

/**
 * How long the video lasts. With sound it follows the sound (never shorter than the pictures need),
 * without it each picture gets the set time. A named end is obeyed or refused; nothing is cut to fit.
 */
export function videoLength(
  context: SlideshowContext,
  pictures: number,
  soundSec: number | null,
): number {
  const { plan, settings, job } = context;
  const end = plan.trim?.endSec;
  const floor = pictures * settings.minSecondsPerImage;
  const natural = soundSec ?? end ?? pictures * settings.secondsPerImage;
  if (end !== undefined && natural < floor) {
    overLimit('pictures', pictures, natural / settings.minSecondsPerImage);
  }
  const length = Math.max(natural, floor);
  if (length > job.limits.maxDurationSec) {
    overLimit('durationSec', length, job.limits.maxDurationSec);
  }
  return length;
}

/** Frames each picture is held, with the rounding spread so the total stays exact. */
export function holdFrames(pictures: number, lengthSec: number, fps: number): number[] {
  const at = (index: number): number => Math.round((index * lengthSec * fps) / pictures);
  return Array.from({ length: pictures }, (_, index) => at(index + 1) - at(index));
}

function between(value: number, max: number): number {
  return 2 * Math.round(Math.min(Math.max(value, MIN_SIDE), max) / 2);
}

function assertNamedSize(named: readonly number[], shortCap: number): void {
  const longCap = longSide(shortCap);
  if (named.length > 0 && Math.max(...named) > longCap) {
    overLimit('pixelsPerSide', Math.max(...named), longCap);
  }
  if (named.length === 2 && Math.min(...named) > shortCap) {
    overLimit('videoHeight', Math.min(...named), shortCap);
  }
}

/** The first picture decides the shape unless a size was asked; above a cap is refused. */
export function canvasFor(context: SlideshowContext, first: Canvas): Canvas {
  const shortCap = context.job.limits.maxVideoHeight;
  const longCap = longSide(shortCap);
  const { width, height } = context.plan.resize ?? {};
  assertNamedSize(
    [width, height].filter((side) => side !== undefined),
    shortCap,
  );
  const ratio = first.width / first.height;
  if (width !== undefined) {
    return { width: between(width, longCap), height: between(height ?? width / ratio, longCap) };
  }
  if (height !== undefined) {
    return { width: between(height * ratio, longCap), height: between(height, longCap) };
  }
  const short = between(Math.min(first.width, first.height), shortCap);
  const long = between(short * Math.max(ratio, 1 / ratio), longCap);
  return ratio >= 1 ? { width: long, height: short } : { width: short, height: long };
}
