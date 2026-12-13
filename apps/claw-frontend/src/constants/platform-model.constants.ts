import { HighlightErrorCode } from '@claw/shared-types';

import { LivePolicyModelErrorCode } from '@/enums/live-policy-model-error-code.enum';
import { ModelCapabilityBadge } from '@/enums/model-capability-badge.enum';

/** A model with one of these generates media: no platform text client can call it. */
export const PLATFORM_MODEL_NON_TEXT_BADGES: readonly ModelCapabilityBadge[] = [
  ModelCapabilityBadge.ImageOutput,
  ModelCapabilityBadge.VideoOutput,
  ModelCapabilityBadge.AudioOutput,
];

/**
 * Connectors a speech chain may name: file-service has an audio adapter for these two only (OpenAI
 * hears with its own fixed model, so an OpenAI entry picks the provider).
 */
export const PLATFORM_SPEECH_PROVIDERS: readonly string[] = ['GEMINI', 'OPENAI'];

/** Picker group for saved models the catalogue does not offer. */
export const PLATFORM_MODEL_SAVED_GROUP_KEY = 'platform-saved';

/** A refused model chain save (Highlight Studio and Live) to its translated sentence. */
export const PLATFORM_MODEL_ERROR_MESSAGE_KEYS: ReadonlyMap<string, string> = new Map<
  string,
  string
>([
  [HighlightErrorCode.HIGHLIGHT_POLICY_MODEL_STYLE_MISMATCH, 'platformModels.errors.styleMismatch'],
  [HighlightErrorCode.HIGHLIGHT_POLICY_MODEL_UNKNOWN, 'platformModels.errors.unknownModel'],
  [HighlightErrorCode.HIGHLIGHT_POLICY_MODEL_NOT_VISION, 'platformModels.errors.notVision'],
  [
    HighlightErrorCode.HIGHLIGHT_POLICY_CATALOG_UNAVAILABLE,
    'platformModels.errors.catalogUnavailable',
  ],
  [LivePolicyModelErrorCode.STYLE_MISMATCH, 'platformModels.errors.styleMismatch'],
  [LivePolicyModelErrorCode.UNKNOWN_MODEL, 'platformModels.errors.unknownModel'],
  [LivePolicyModelErrorCode.NOT_VISION, 'platformModels.errors.notVision'],
  [LivePolicyModelErrorCode.CATALOG_UNAVAILABLE, 'platformModels.errors.catalogUnavailable'],
]);
