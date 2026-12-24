import { classifyAudioOutputModel, classifyMediaOutputModel } from '@claw/shared-utilities';

/**
 * Whether a model of this kind can appear in the chat picker at all: CHAT, or
 * a model that GENERATES media: AUDIO that speaks or plays music, IMAGE and
 * VIDEO that the shared media tables know. Input-only audio (whisper,
 * transcribe, realtime), TRANSCRIPTION, DECISION, EMBEDDING, RERANKER and TOOL
 * never do, whatever their exposure. The one rule `getAvailableModels`, the
 * exposure warning and the visibility diagnostic share.
 */
export function isPickerKind(kind: string, modelKey: string): boolean {
  if (kind === 'CHAT') return true;
  if (kind === 'AUDIO') return classifyAudioOutputModel(modelKey) !== undefined;
  return (kind === 'IMAGE' || kind === 'VIDEO') && classifyMediaOutputModel(modelKey) !== undefined;
}
