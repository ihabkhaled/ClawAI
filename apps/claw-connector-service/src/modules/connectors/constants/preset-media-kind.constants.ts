import { ModelKind } from '../../../generated/prisma';

export const PRESET_MEDIA_VIDEO_ID_PATTERN = /(?:^|[^a-z0-9])video(?:[^a-z0-9]|$)/iu;

export const PRESET_MEDIA_IMAGE_ID_PATTERN =
  /dall-e|flux|stable-diffusion|sdxl|imagen|imagine|(?:^|[-/_])image(?:[-/_]|$)/iu;

/** Groq lists its Orpheus speech models without a type or tag. */
export const PRESET_MEDIA_SPEECH_ID_PATTERN = /orpheus|canopylabs/iu;

/** The Cloudflare task name of an image generator (already used by the preset tests). */
export const PRESET_MEDIA_IMAGE_TASK_NAME = 'text-to-image';

export const PRESET_MODALITY_VIDEO = 'video';
export const PRESET_MODALITY_IMAGE = 'image';
export const PRESET_MODALITY_AUDIO = 'audio';
export const PRESET_MODALITY_TEXT = 'text';

export const PRESET_MODALITY_SPEECH = 'speech';
export const PRESET_MODALITY_TRANSCRIPTION = 'transcription';
export const PRESET_MODALITY_DECISIONS = 'decisions';
/** Output types that are never offered, whatever the id looks like. */
export const PRESET_DROPPED_MODALITIES: readonly string[] = ['embeddings', 'rerank'];

/** Output types that name the kind outright (OpenRouter), so the id is not guessed from. */
export const PRESET_KIND_BY_OUTPUT: ReadonlyArray<readonly [string, ModelKind]> = [
  [PRESET_MODALITY_SPEECH, ModelKind.AUDIO],
  [PRESET_MODALITY_TRANSCRIPTION, ModelKind.TRANSCRIPTION],
  [PRESET_MODALITY_DECISIONS, ModelKind.DECISION],
];
