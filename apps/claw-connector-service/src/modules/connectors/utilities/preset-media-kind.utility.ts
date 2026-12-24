import { ModelKind } from '../../../generated/prisma';
import {
  PRESET_DROPPED_MODALITIES,
  PRESET_KIND_BY_OUTPUT,
  PRESET_MEDIA_IMAGE_ID_PATTERN,
  PRESET_MEDIA_IMAGE_TASK_NAME,
  PRESET_MEDIA_SPEECH_ID_PATTERN,
  PRESET_MEDIA_VIDEO_ID_PATTERN,
  PRESET_MODALITY_AUDIO,
  PRESET_MODALITY_IMAGE,
  PRESET_MODALITY_TEXT,
  PRESET_MODALITY_VIDEO,
} from '../constants/preset-media-kind.constants';
import { type PresetModelListEntry } from '../types/provider-api.types';
import { nonChatKindForModelKey } from './model-kind.utility';

const SPEECH_KINDS: ReadonlySet<ModelKind> = new Set<ModelKind>([
  ModelKind.TRANSCRIPTION,
  ModelKind.DECISION,
  ModelKind.AUDIO,
]);

/**
 * The media kind of a preset's listed model that is NOT a chat model, or `null` when it is
 * something else (an embedding, a reranker, a moderation model, an inactive entry) that sync
 * still drops. The provider's own modality report wins, then the task name, then the id. Never
 * returns CHAT: a media model gets a row of its own kind or no row.
 */
export function presetMediaKind(entry: PresetModelListEntry): ModelKind | null {
  if (entry.active === false) return null;
  const outputs = entry.outputModalities.map((modality) => modality.toLowerCase());
  if (outputs.some((output) => PRESET_DROPPED_MODALITIES.includes(output))) return null;
  const named = PRESET_KIND_BY_OUTPUT.find(([modality]) => outputs.includes(modality));
  if (named !== undefined) return named[1];
  const idKind = nonChatKindForModelKey(entry.id);
  if (idKind !== null && !SPEECH_KINDS.has(idKind)) return null;
  if (outputs.includes(PRESET_MODALITY_VIDEO) || PRESET_MEDIA_VIDEO_ID_PATTERN.test(entry.id)) {
    return ModelKind.VIDEO;
  }
  if (idKind !== null && SPEECH_KINDS.has(idKind)) return idKind;
  if (PRESET_MEDIA_SPEECH_ID_PATTERN.test(entry.id)) return ModelKind.AUDIO;
  if (
    outputs.includes(PRESET_MODALITY_IMAGE) ||
    entry.taskName?.toLowerCase() === PRESET_MEDIA_IMAGE_TASK_NAME ||
    PRESET_MEDIA_IMAGE_ID_PATTERN.test(entry.id)
  ) {
    return ModelKind.IMAGE;
  }
  return outputs.includes(PRESET_MODALITY_AUDIO) && !outputs.includes(PRESET_MODALITY_TEXT)
    ? ModelKind.AUDIO
    : null;
}
