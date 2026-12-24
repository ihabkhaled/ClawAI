import type {
  AudioClip,
  AudioProviderUsage,
  AudioSynthesisRequest,
} from './audio-generation.types';

/** `style` is sent as a `speech_metadata` annotation on 3.8 models; `chunkCharacters` cuts long text (absent sends it whole). */
export type GeminiSpeechRequest = AudioSynthesisRequest;

export type GeminiInteractionAudioBlock = { type?: string; data?: string; mime_type?: string };

export type GeminiSpeechInteractionResponse = {
  steps?: Array<{ type?: string; content?: GeminiInteractionAudioBlock[] }>;
};

export type ParsedWav = {
  sampleRate: number;
  channels: number;
  pcm: Buffer;
};

/** One spoken piece of a Gemini speech call, with the usage its call reported (null when none). */
export type GeminiSpeechPiece = { clip: AudioClip; usage: AudioProviderUsage | null };
