import type { AudioSynthesisRequest } from './audio-generation.types';

/** `language` is a BCP-47 code such as `ar-EG` (empty means `auto`); `speed` is clamped to 0.7 to 1.5. */
export type XaiSpeechRequest = AudioSynthesisRequest;

export type XaiSpeechBody = {
  text: string;
  language: string;
  voice_id: string;
  speed: number;
  output_format: { codec: 'mp3' | 'wav'; sample_rate: number; bit_rate?: number };
};
