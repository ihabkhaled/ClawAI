import { fitVideoHeight, fitVideoLength } from '@claw/shared-utilities';

import { VIDEO_PROVIDER_GROK, VIDEO_PROVIDER_OPENROUTER } from '../../../common/constants';
import {
  GROK_VIDEO_FALLBACK_LIMITS,
  OPENROUTER_VIDEO_LIMITS,
  VIDEO_MODEL_LIMIT_RULES,
} from '../constants/video-model-limits.constants';
import type {
  VideoAdminCaps,
  VideoModelLimitRule,
  VideoShotRefusal,
} from '../types/video-shot.types';
import { videoPriceKey } from './video-price-key.utility';

/** The vendor's rule for one model; undefined for a provider this service does not film with. */
export function videoModelRule(provider: string, model: string): VideoModelLimitRule | undefined {
  const bare = videoPriceKey(model).toLowerCase();
  const exact = VIDEO_MODEL_LIMIT_RULES.find(
    (rule) => rule.provider === provider && (bare === rule.model || bare.startsWith(rule.model)),
  );
  if (exact !== undefined) {
    return exact;
  }
  if (provider === VIDEO_PROVIDER_GROK) {
    return { provider, model: bare, ...GROK_VIDEO_FALLBACK_LIMITS };
  }
  return provider === VIDEO_PROVIDER_OPENROUTER
    ? { provider, model: bare, ...OPENROUTER_VIDEO_LIMITS }
    : undefined;
}

/** The vendor's rule narrowed by the admin settings: what a user may really ask for. */
export function offeredVideoLimits(
  rule: VideoModelLimitRule,
  caps: VideoAdminCaps,
): Pick<VideoModelLimitRule, 'minSeconds' | 'maxSeconds' | 'heights' | 'shapes'> {
  const heights = rule.heights.filter((height) => height <= caps.maxHeight);
  const smallest = Math.min(...rule.heights);
  return {
    minSeconds: rule.minSeconds,
    maxSeconds: Math.max(rule.minSeconds, Math.min(rule.maxSeconds, caps.maxSeconds)),
    heights: heights.length === 0 ? [smallest] : heights,
    shapes: rule.shapes.filter((shape) => caps.shapes.includes(shape)),
  };
}

/**
 * The refusal, in words, when a request is outside what the model takes; null when it can go. The
 * number asked is never changed: the answer names the longest or the nearest value instead.
 */
export function videoShotRefusal(
  limits: Pick<VideoModelLimitRule, 'minSeconds' | 'maxSeconds' | 'heights' | 'shapes'>,
  asked: { durationSeconds: number; aspectRatio: string; heightPixels: number },
): VideoShotRefusal | null {
  const length = fitVideoLength(asked.durationSeconds, {
    minSeconds: limits.minSeconds,
    maxSeconds: limits.maxSeconds,
  });
  if (!Number.isInteger(asked.durationSeconds) || length.status !== 'within') {
    return lengthRefusal(asked.durationSeconds, length.status, limits);
  }
  if (!limits.shapes.includes(asked.aspectRatio)) {
    const nearest = limits.shapes.at(0) ?? '16:9';
    return {
      code: 'VIDEO_SHAPE_NOT_SUPPORTED',
      message: `This video model does not film the ${asked.aspectRatio} shape. It films ${limits.shapes.join(', ')}. Ask for one of those.`,
      allowed: nearest,
    };
  }
  const height = fitVideoHeight(asked.heightPixels, limits.heights);
  if (height.status === 'not-offered') {
    return {
      code: 'VIDEO_SIZE_NOT_SUPPORTED',
      message: `A ${String(asked.heightPixels)}p video is not offered here. The sizes offered are ${limits.heights.map((value) => `${String(value)}p`).join(', ')}.`,
      allowed: height.largestOfferedHeight,
    };
  }
  return null;
}

function lengthRefusal(
  asked: number,
  status: 'over' | 'under' | 'within',
  limits: Pick<VideoModelLimitRule, 'minSeconds' | 'maxSeconds'>,
): VideoShotRefusal {
  if (status === 'under') {
    return {
      code: 'VIDEO_LENGTH_NOT_SUPPORTED',
      message: `${String(asked)} seconds is too short: the shortest clip this video model makes is ${String(limits.minSeconds)} seconds.`,
      allowed: limits.minSeconds,
    };
  }
  return {
    code: 'VIDEO_LENGTH_NOT_SUPPORTED',
    message:
      status === 'over'
        ? `${String(asked)} seconds is more than one clip can be: the longest this video model makes in one clip is ${String(limits.maxSeconds)} seconds. Ask for ${String(limits.maxSeconds)} seconds or less, or ask for a longer video made of several shots.`
        : `A clip is a whole number of seconds from ${String(limits.minSeconds)} to ${String(limits.maxSeconds)}.`,
    allowed: limits.maxSeconds,
  };
}

/**
 * The height a clip is filmed at when nobody named one: the admin default if the model offers it,
 * else the largest size it offers at or below it, else its smallest. Never above what was asked
 * for in money terms.
 */
export function defaultVideoHeight(heights: readonly number[], adminDefault: number): number {
  const sorted = [...heights].sort((left, right) => left - right);
  const atOrBelow = sorted.filter((height) => height <= adminDefault);
  return atOrBelow.at(-1) ?? sorted.at(0) ?? adminDefault;
}
