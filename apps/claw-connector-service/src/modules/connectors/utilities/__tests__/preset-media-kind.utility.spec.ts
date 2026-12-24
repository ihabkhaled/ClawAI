import { type PresetModelListEntry } from '../../types/provider-api.types';
import { presetMediaKind } from '../preset-media-kind.utility';

function entry(overrides: Partial<PresetModelListEntry>): PresetModelListEntry {
  return {
    id: 'm',
    tags: [],
    inputModalities: [],
    outputModalities: [],
    supportedParameters: [],
    ...overrides,
  };
}

describe('presetMediaKind', () => {
  it.each([
    ['Groq Whisper', entry({ id: 'whisper-large-v3-turbo' }), 'TRANSCRIPTION'],
    ['a transcribe id', entry({ id: 'vendor/model-transcribe-2' }), 'TRANSCRIPTION'],
    ['Groq Orpheus', entry({ id: 'canopylabs/orpheus-arabic-saudi' }), 'AUDIO'],
    ['a TTS id', entry({ id: 'vendor/voice-tts-1' }), 'AUDIO'],
    ['audio-only output', entry({ outputModalities: ['audio'] }), 'AUDIO'],
    ['an image output modality', entry({ outputModalities: ['image', 'text'] }), 'IMAGE'],
    ['an image id', entry({ id: 'google/gemini-3-pro-image-preview' }), 'IMAGE'],
    ['a Cloudflare text-to-image task', entry({ taskName: 'Text-to-Image' }), 'IMAGE'],
    ['a video output modality', entry({ outputModalities: ['video'] }), 'VIDEO'],
    ['a video id', entry({ id: 'x-ai/grok-imagine-video' }), 'VIDEO'],
    ['a decision id', entry({ id: 'Cloudflare/clef-2' }), 'DECISION'],
  ])('classes %s', (_label, candidate, kind) => {
    expect(presetMediaKind(candidate)).toBe(kind);
  });

  it.each([
    ['an inactive model', entry({ id: 'whisper-large-v3', active: false })],
    ['an embedding', entry({ id: 'text-embedding-image-1' })],
    ['a reranker', entry({ id: 'rerank-image-2' })],
    ['a moderation model', entry({ id: 'omni-moderation-latest' })],
    ['an unknown model', entry({ id: 'plain-model' })],
    ['audio plus text output', entry({ outputModalities: ['audio', 'text'] })],
  ])('drops %s', (_label, candidate) => {
    expect(presetMediaKind(candidate)).toBeNull();
  });
});
