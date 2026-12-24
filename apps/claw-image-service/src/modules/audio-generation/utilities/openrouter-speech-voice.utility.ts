import {
  OPENROUTER_ELEVENLABS_PREFIX,
  OPENROUTER_INSTRUCTION_MODELS,
  OPENROUTER_NO_SPEED_MODEL_PREFIX,
  OPENROUTER_SPEECH_SPEED_RANGES,
  OPENROUTER_SPEECH_VOICE_CATALOGS,
} from '../constants/openrouter-speech.constants';
import type { OpenRouterVoiceCatalog } from '../types/openrouter-speech.types';

export function openRouterVoiceCatalog(model: string): OpenRouterVoiceCatalog | undefined {
  const id = model.trim();
  return OPENROUTER_SPEECH_VOICE_CATALOGS.get(
    id.startsWith(OPENROUTER_ELEVENLABS_PREFIX) ? OPENROUTER_ELEVENLABS_PREFIX : id,
  );
}

/** The picked voice when the model has it, else the model's default; empty for a model we have no list for. */
export function openRouterVoiceFor(model: string, picked: string): string {
  const catalog = openRouterVoiceCatalog(model);
  if (catalog === undefined) {
    return '';
  }
  const wanted = picked.trim().toLowerCase();
  return catalog.voices.find((name) => name.toLowerCase() === wanted) ?? catalog.defaultVoice;
}

/** Inside the range the model takes; none for a model that lists no speed. */
export function openRouterSpeed(model: string, speed: number | undefined): number | undefined {
  if (speed === undefined || model.startsWith(OPENROUTER_NO_SPEED_MODEL_PREFIX)) {
    return undefined;
  }
  const range = OPENROUTER_SPEECH_SPEED_RANGES.find((entry) => model.startsWith(entry.prefix));
  return range === undefined ? speed : Math.min(range.max, Math.max(range.min, speed));
}

/** The delivery style, only for a model that lists `instructions`; blank is left out. */
export function openRouterInstructions(
  model: string,
  style: string | undefined,
): string | undefined {
  const words = style?.trim() ?? '';
  return words.length > 0 && OPENROUTER_INSTRUCTION_MODELS.has(model) ? words : undefined;
}
