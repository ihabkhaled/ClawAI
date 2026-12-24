import { MAX_FILE_SIZE } from '../types/files.types';

/**
 * Audio a sibling service made for its owner. "Read aloud" (multimodal batch 9) sends OpenAI tts-1 MP3
 * or the WAV chat-service wraps around Gemini's PCM; live-service hands back platform sound as MP3 or M4A.
 */
export const GENERATED_AUDIO_MIME_TYPES = ['audio/mpeg', 'audio/mp4', 'audio/wav'] as const;

/** Base64 of the largest file the service stores (4 chars per 3 bytes, padded). */
export const GENERATED_AUDIO_MAX_BASE64_LENGTH = Math.ceil(MAX_FILE_SIZE / 3) * 4;

/** The text that was spoken, kept as the file's extracted text. */
export const GENERATED_AUDIO_TRANSCRIPT_MAX_LENGTH = 20_000;

export const GENERATED_AUDIO_FILENAME_MAX_LENGTH = 200;
