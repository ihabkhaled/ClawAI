import { convertAudioSettings } from '@claw/shared-convert';
import { FileErrorCode, type FileOp, FileOpType } from '@claw/shared-types';

import { AUDIO_OPS, PERCENT } from './audio.constants';
import type { AudioPlan, Outcome } from './audio.types';
import { done, fail, overLimit } from './audio-outcome.utility';

function mergeOrder(order: readonly number[] | undefined, inputs: number): Outcome<number[]> {
  const positions = order ?? Array.from({ length: inputs }, (_, index) => index + 1);
  const valid =
    positions.length >= 2 &&
    new Set(positions).size === positions.length &&
    positions.every(
      (position) => Number.isInteger(position) && position >= 1 && position <= inputs,
    );
  return valid
    ? done(positions.map((position) => position - 1))
    : fail(FileErrorCode.SOURCE_MISSING, { op: FileOpType.MERGE });
}

function checkedSpeed(factor: number): Outcome<number> {
  const { minSpeedPercent, maxSpeedPercent } = convertAudioSettings.settings;
  const min = minSpeedPercent.min / PERCENT;
  const max = maxSpeedPercent.max / PERCENT;
  if (!(factor >= min)) {
    return overLimit('minSpeed', min, factor);
  }
  return factor <= max ? done(factor) : overLimit('maxSpeed', max, factor);
}

function checkedGain(gainDb: number): Outcome<number> {
  const max = convertAudioSettings.settings.maxGainDb.max;
  return Math.abs(gainDb) <= max ? done(gainDb) : overLimit('gainDb', max, gainDb);
}

/** Adds one op to the plan, range-checking its numbers. */
function apply(plan: AudioPlan, op: FileOp, inputs: number): Outcome<AudioPlan> {
  switch (op.type) {
    case FileOpType.MERGE: {
      const order = mergeOrder(op.order, inputs);
      return order.ok ? done({ ...plan, merge: order.value }) : order;
    }
    case FileOpType.TRIM: {
      const { startSec, endSec } = op;
      const trim = {
        ...(startSec !== undefined && { startSec }),
        ...(endSec !== undefined && { endSec }),
      };
      return done({ ...plan, trim });
    }
    case FileOpType.VOLUME: {
      const gain = checkedGain(op.gainDb);
      return gain.ok ? done({ ...plan, gainDb: gain.value }) : gain;
    }
    case FileOpType.SPEED: {
      const speed = checkedSpeed(op.factor);
      return speed.ok ? done({ ...plan, speed: speed.value }) : speed;
    }
    case FileOpType.COMPRESS: {
      const { targetBytes, quality } = op;
      const compress = {
        ...(targetBytes !== undefined && { targetBytes }),
        ...(quality !== undefined && { quality }),
      };
      return done({ ...plan, compress });
    }
    case FileOpType.METADATA: {
      return done({ ...plan, keepMetadata: op.keep });
    }
    default: {
      return fail(FileErrorCode.UNSUPPORTED_FORMAT, { op: op.type });
    }
  }
}

/** Turns the ops into one plan. An op this engine cannot do, or one given twice, is refused. */
export function planAudio(ops: readonly FileOp[], inputs: number): Outcome<AudioPlan> {
  let plan: AudioPlan = {
    merge: null,
    trim: null,
    gainDb: 0,
    speed: 1,
    compress: null,
    keepMetadata: false,
  };
  const seen = new Set<FileOpType>();
  for (const op of ops) {
    if (!AUDIO_OPS.has(op.type) || seen.has(op.type)) {
      return fail(FileErrorCode.UNSUPPORTED_FORMAT, { op: op.type });
    }
    seen.add(op.type);
    const next = apply(plan, op, inputs);
    if (!next.ok) {
      return next;
    }
    plan = next.value;
  }
  return done(plan);
}
