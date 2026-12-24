import { Logger } from '@nestjs/common';

import { AudioFailureCode } from '../../../common/enums';
import { AUDIO_MIME_WAV } from '../constants/audio-generation.constants';
import type { AudioProviderConfig, AudioProviderResult } from '../types/audio-generation.types';
import type { GeminiSpeechPiece, GeminiSpeechRequest } from '../types/gemini-speech.types';
import { audioFailure } from '../utilities/audio-provider-error.utility';
import { audioPriceKey, geminiBase } from '../utilities/audio-wire.utility';
import {
  sumUsage,
  synthesizeGenerateContent,
  synthesizeInteraction,
  usesInteractions,
} from '../utilities/gemini-speech-call.utility';
import { splitSpeechText } from '../utilities/gemini-speech-text.utility';
import { joinWavClips } from '../utilities/gemini-speech-wav.utility';

const logger = new Logger('GeminiSpeechAdapter');

/**
 * Gemini speech. `gemini-3.8-*` models go through the Interactions endpoint and answer with a
 * finished WAV (kept as is, with its C2PA chunk, when the text fits one call); older models use
 * `generateContent` and answer 16-bit PCM, wrapped here in a WAV header. Text longer than
 * `chunkCharacters` is cut at sentence ends, spoken piece by piece in order, and joined into one
 * WAV (a joined clip carries no C2PA chunk). The container is always WAV.
 */
export const synthesizeGeminiSpeech = async (
  config: AudioProviderConfig,
  request: GeminiSpeechRequest,
): Promise<AudioProviderResult> => {
  const base = geminiBase(config);
  const model = audioPriceKey(request.model);
  const texts = splitSpeechText(request.prompt, request.chunkCharacters);
  logger.log(
    `synthesize: model=${model} characters=${String(request.prompt.length)} pieces=${String(texts.length)}`,
  );
  const speak = usesInteractions(model) ? synthesizeInteraction : synthesizeGenerateContent;
  const pieces: GeminiSpeechPiece[] = [];
  for (const text of texts) {
    pieces.push(await speak(config, base, model, text, request));
  }
  const only = pieces[0];
  if (pieces.length === 1 && only !== undefined) {
    return {
      bytes: only.clip.bytes,
      mimeType: AUDIO_MIME_WAV,
      durationSeconds: only.clip.durationSeconds,
      usage: only.usage,
    };
  }
  const joined = joinWavClips(pieces.map((piece) => piece.clip));
  if (joined === null) {
    throw audioFailure(
      AudioFailureCode.NO_AUDIO_RETURNED,
      'Gemini audio pieces could not be joined',
    );
  }
  return {
    bytes: joined.bytes,
    mimeType: AUDIO_MIME_WAV,
    durationSeconds: joined.durationSeconds,
    usage: sumUsage(pieces),
  };
};
