import { XAI_DEFAULT_BASE_URL } from '../../image-generation/constants/xai-image.constants';

export const XAI_SPEECH_DEFAULT_BASE_URL = XAI_DEFAULT_BASE_URL;

// invariant(provider-limit): the slowest speaking speed xAI documents, its range is 0.7 to 1.5
export const XAI_SPEECH_SPEED_MIN = 0.7;
// invariant(provider-limit): the fastest speaking speed xAI documents
export const XAI_SPEECH_SPEED_MAX = 1.5;

// invariant(provider-limit): xAI documents 60,000 characters per unary request.
export const XAI_SPEECH_MAX_CHARACTERS = 60_000;

export const XAI_SPEECH_DEFAULT_VOICE = 'eve';
// invariant(vendor-catalog): the xAI voices read on docs.grok.com (the full list is GET /v1/tts/voices, not read)
export const XAI_SPEECH_VOICES: readonly string[] = ['eve', 'ara', 'rex'];
export const XAI_SPEECH_AUTO_LANGUAGE = 'auto';

// invariant(provider-limit): the documented default output, MP3 at 24 kHz.
export const XAI_SPEECH_SAMPLE_RATE = 24_000;
// invariant(provider-limit): the default MP3 bit rate xAI documents
export const XAI_SPEECH_MP3_BIT_RATE = 128_000;
