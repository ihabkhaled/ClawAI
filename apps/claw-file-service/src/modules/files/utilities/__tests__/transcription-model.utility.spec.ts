import { describe, expect, it } from 'vitest';
import { openAiResponseFormat, openAiTranscriptionModel } from '../transcription-model.utility';

describe('openAiTranscriptionModel', () => {
  it('is gpt-transcribe, never a model that closes 2027-02-26', () => {
    expect(openAiTranscriptionModel()).toBe('gpt-transcribe');
  });
});

describe('openAiResponseFormat', () => {
  it.each([
    ['gpt-transcribe', 'json'],
    ['gpt-4o-mini-transcribe', 'json'],
    ['gpt-4o-transcribe', 'json'],
    ['whisper-1', 'verbose_json'],
    ['whisper-large-v3-turbo', 'verbose_json'],
  ])('%s -> %s', (model, format) => {
    expect(openAiResponseFormat(model)).toBe(format);
  });
});
