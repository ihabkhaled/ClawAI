import { videoEngineSettings } from '@claw/shared-convert';
import { FileErrorCode, FileFormat, type FileOp, FileOpType } from '@claw/shared-types';

import {
  ALLOWED_OPS,
  AUDIO_CODEC_ARGS,
  CONTAINER_OUTPUTS,
  FRAME_OUTPUTS,
  MAX_GAIN_DB,
  PERCENT,
  SUBTITLE_FORMATS,
} from '../constants/video.constants';
import type { Span, VideoPlan, VideoSettingValues, VideoSource } from '../types/video.types';
import { failedCheck, overLimit, refuse } from './video-refusal.utility';

function isSeconds(value: number | undefined): boolean {
  return value === undefined || (Number.isFinite(value) && value >= 0);
}

function isSize(value: number | undefined): boolean {
  return value === undefined || (Number.isInteger(value) && value > 0);
}

/** The contract is only compile-time, so every number that reaches ffmpeg is checked here. */
function isValid(op: FileOp): boolean {
  switch (op.type) {
    case FileOpType.TRIM: {
      return isSeconds(op.startSec) && isSeconds(op.endSec);
    }
    case FileOpType.SPLIT: {
      return Number.isFinite(op.every) && (op.every ?? 0) >= 1;
    }
    case FileOpType.RESIZE: {
      const given = op.width !== undefined || op.height !== undefined;
      return given && isSize(op.width) && isSize(op.height);
    }
    case FileOpType.CROP: {
      const offsets = [op.x, op.y].every((value) => Number.isInteger(value) && value >= 0);
      return offsets && isSize(op.width) && isSize(op.height);
    }
    case FileOpType.ROTATE: {
      return [90, 180, 270].includes(op.degrees) && op.ranges === undefined;
    }
    case FileOpType.SPEED: {
      const { minSpeedPercent, maxSpeedPercent } = videoEngineSettings.settings;
      const percent = op.factor * PERCENT;
      return percent >= minSpeedPercent.min && percent <= maxSpeedPercent.max;
    }
    case FileOpType.VOLUME: {
      return Math.abs(op.gainDb) <= MAX_GAIN_DB;
    }
    case FileOpType.COMPRESS: {
      return isSize(op.targetBytes);
    }
    case FileOpType.FRAMES: {
      return isSeconds(op.atSec) && (op.everySec === undefined || op.everySec > 0);
    }
    default: {
      return true;
    }
  }
}

export function toPlan(ops: readonly FileOp[]): VideoPlan {
  const plan = new Map<FileOpType, FileOp>();
  for (const op of ops) {
    if (!ALLOWED_OPS.has(op.type)) {
      refuse(FileErrorCode.UNSUPPORTED_FORMAT);
    }
    if (plan.has(op.type) || !isValid(op)) {
      failedCheck(op.type);
    }
    plan.set(op.type, op);
  }
  return Object.fromEntries(plan) as VideoPlan;
}

export function changesPicture(plan: VideoPlan): boolean {
  return Boolean(plan.resize ?? plan.crop ?? plan.rotate ?? plan.speed);
}

/** An admin switch turned off refuses the whole request; nothing is silently skipped. */
export function assertSwitches(
  plan: VideoPlan,
  output: FileFormat,
  settings: VideoSettingValues,
  has: { subtitleInput: boolean; images: boolean },
): void {
  const edit = changesPicture(plan) || Boolean(plan.mute ?? plan.volume);
  const wanted: readonly [boolean, boolean][] = [
    [CONTAINER_OUTPUTS.has(output), settings.convertEnabled],
    [output === FileFormat.GIF, settings.gifEnabled],
    [FRAME_OUTPUTS.has(output), settings.framesEnabled],
    [AUDIO_CODEC_ARGS.has(output), settings.audioExtractEnabled],
    [SUBTITLE_FORMATS.has(output) || has.subtitleInput, settings.subtitlesEnabled],
    [Boolean(plan.trim ?? plan.split), settings.trimEnabled],
    [Boolean(plan.merge), settings.mergeEnabled],
    [Boolean(plan.compress), settings.compressEnabled],
    [edit, settings.editEnabled],
    [has.images, settings.slideshowEnabled],
  ];
  if (wanted.some(([used, on]) => used && !on)) {
    refuse(FileErrorCode.ENGINE_UNAVAILABLE, { check: 'switchedOff' });
  }
}

/** Slower or faster than an admin allows is refused with the numbers. */
export function assertSpeed(plan: VideoPlan, settings: VideoSettingValues): void {
  const percent = (plan.speed?.factor ?? 1) * PERCENT;
  if (percent < settings.minSpeedPercent) {
    overLimit('minSpeedPercent', percent, settings.minSpeedPercent);
  }
  if (percent > settings.maxSpeedPercent) {
    overLimit('maxSpeedPercent', percent, settings.maxSpeedPercent);
  }
}

/** A crop must lie inside the picture; the message carries the picture's own size. */
export function assertCropInside(plan: VideoPlan, source: VideoSource): void {
  if (!plan.crop) {
    return;
  }
  const { x, y, width, height } = plan.crop;
  if (x + width > source.width) {
    overLimit('cropWidth', x + width, source.width);
  }
  if (y + height > source.height) {
    overLimit('cropHeight', y + height, source.height);
  }
}

/** The asked part of the source. A start past the end is refused with the length. */
export function spanOf(plan: VideoPlan, source: VideoSource): Span {
  const start = plan.trim?.startSec ?? 0;
  const end = Math.min(plan.trim?.endSec ?? source.durationSec, source.durationSec);
  if (start >= source.durationSec) {
    overLimit('startSec', start, source.durationSec);
  }
  if (end <= start) {
    failedCheck('range');
  }
  return { start, end };
}

export function splitSpans(span: Span, everySec: number, maxParts: number): Span[] {
  // A sliver left by rounding is not a part of its own.
  const count = Math.max(1, Math.ceil((span.end - span.start - 0.05) / everySec));
  if (count > maxParts) {
    overLimit('splitParts', count, maxParts);
  }
  return Array.from({ length: count }, (_, index) => ({
    start: span.start + index * everySec,
    end: Math.min(span.end, span.start + (index + 1) * everySec),
  }));
}

export function frameTimes(
  plan: VideoPlan,
  source: VideoSource,
  span: Span,
  maxFrames: number,
): number[] {
  const every = plan.frames?.everySec;
  if (every === undefined) {
    const at = plan.frames?.atSec ?? span.start;
    if (at >= source.durationSec) {
      overLimit('atSec', at, source.durationSec);
    }
    return [at];
  }
  const count = Math.max(1, Math.ceil((span.end - span.start - 0.05) / every));
  if (count > maxFrames) {
    overLimit('frames', count, maxFrames);
  }
  return Array.from({ length: count }, (_, index) => span.start + index * every);
}
