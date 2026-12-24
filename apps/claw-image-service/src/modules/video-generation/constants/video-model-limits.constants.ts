import { VIDEO_PROVIDER_GEMINI, VIDEO_PROVIDER_GROK } from '../../../common/constants';
import {
  OMNI_ASPECT_RATIOS,
  OMNI_HEIGHTS,
  OMNI_MAX_SECONDS,
  OMNI_MIN_SECONDS,
} from './omni-video.constants';
import {
  XAI_VIDEO_ASPECT_RATIOS,
  XAI_VIDEO_BASE_HEIGHTS,
  XAI_VIDEO_MAX_SECONDS,
  XAI_VIDEO_MIN_SECONDS,
  XAI_VIDEO_MODEL_HEIGHTS,
} from './xai-video.constants';
import type { VideoModelLimitRule } from '../types/video-shot.types';

/**
 * What one vendor accepts for ONE clip, by provider and model. First match wins, so the longer id is
 * listed first. An id with no rule of its own gets its provider's `fallback` rule (an unlisted
 * `grok-imagine-video-*` id gets the classic heights), never an invented one.
 */
export const VIDEO_MODEL_LIMIT_RULES: readonly VideoModelLimitRule[] = [
  ...[...XAI_VIDEO_MODEL_HEIGHTS.entries()].map(([model, heights]) => ({
    provider: VIDEO_PROVIDER_GROK,
    model,
    minSeconds: XAI_VIDEO_MIN_SECONDS,
    maxSeconds: XAI_VIDEO_MAX_SECONDS,
    heights,
    shapes: XAI_VIDEO_ASPECT_RATIOS,
  })),
  {
    provider: VIDEO_PROVIDER_GEMINI,
    model: 'gemini-omni',
    minSeconds: OMNI_MIN_SECONDS,
    maxSeconds: OMNI_MAX_SECONDS,
    heights: OMNI_HEIGHTS,
    shapes: OMNI_ASPECT_RATIOS,
  },
];

/** Grok ids with no rule of their own (a newer `grok-imagine-video-*`): the classic limits. */
export const GROK_VIDEO_FALLBACK_LIMITS: Omit<VideoModelLimitRule, 'provider' | 'model'> = {
  minSeconds: XAI_VIDEO_MIN_SECONDS,
  maxSeconds: XAI_VIDEO_MAX_SECONDS,
  heights: XAI_VIDEO_BASE_HEIGHTS,
  shapes: XAI_VIDEO_ASPECT_RATIOS,
};

/**
 * OpenRouter video models: the catalogue (`GET /api/v1/videos/models`, supported_durations and
 * supported_resolutions per model) is the truth and is NOT read yet, so these are the widest values
 * this service will send. The vendor refuses anything its model does not take (PROVIDER_REJECTED).
 * Unverified: confirm per model from the catalogue before the switch is turned on.
 */
export const OPENROUTER_VIDEO_LIMITS: Omit<VideoModelLimitRule, 'provider' | 'model'> = {
  minSeconds: OMNI_MIN_SECONDS,
  maxSeconds: OMNI_MAX_SECONDS,
  heights: [480, 720, 1080],
  shapes: ['16:9', '9:16', '1:1'],
};
