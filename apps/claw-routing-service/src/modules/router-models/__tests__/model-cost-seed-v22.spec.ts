import { MODEL_COST_SEED_ENTRIES } from '../constants/model-cost-seed.constants';
import {
  MODEL_COST_CORRECTIONS_V22,
  MODEL_COST_NEW_ENTRIES_V22,
} from '../constants/model-cost-seed-media.constants';
import type { ModelCostSeedEntry } from '../types/model-cost-seed.types';

// Seed v22: media prices by size (OpenRouter's public video, speech and transcription catalogues,
// read 2026-12-24, and the vendor research files of the same day).

const entry = (provider: string, modelKey: string): ModelCostSeedEntry | undefined =>
  MODEL_COST_SEED_ENTRIES.find((e) => e.provider === provider && e.modelKey === modelKey);

describe('Omni 1.2 video, per second by size', () => {
  it.each([
    ['gemini-omni-1.2-flash@360p', 23_172],
    ['gemini-omni-1.2-flash@720p', 69_504],
    ['gemini-omni-1.2-flash@1080p', 104_256],
    ['gemini-omni-1.2-flash@2160p', 208_512],
  ])('%s costs %i micro-USD a second', (key, perSecond) => {
    expect(entry('GEMINI', key)).toMatchObject({
      videoPerUnitMicroUsd: perSecond,
      inputPerMillionMicroUsd: 0,
      outputPerMillionMicroUsd: 0,
    });
  });

  it('prices the bare id at the dearest size, so a size nobody named is never under-billed', () => {
    expect(entry('GEMINI', 'gemini-omni-1.2-flash')?.videoPerUnitMicroUsd).toBe(208_512);
  });

  it('keeps the old Omni 1.1 row for old receipts', () => {
    expect(entry('GEMINI', 'gemini-omni-1.1-flash')?.videoPerUnitMicroUsd).toBe(100_000);
  });
});

describe('Grok video, per second by size', () => {
  it.each([
    ['grok-imagine-video@480p', 50_000],
    ['grok-imagine-video@720p', 70_000],
    ['grok-imagine-video-1.5@480p', 80_000],
    ['grok-imagine-video-1.5@720p', 140_000],
    ['grok-imagine-video-1.5@1080p', 250_000],
    ['grok-imagine-video-1.5-lite@480p', 20_000],
    ['grok-imagine-video-1.5-lite@720p', 30_000],
    ['grok-imagine-video-1.5-lite@1080p', 140_000],
  ])('%s costs %i micro-USD a second', (key, perSecond) => {
    expect(entry('GROK', key)?.videoPerUnitMicroUsd).toBe(perSecond);
  });

  it('corrects the bare classic and 1.5 rows to the 720p price the adapter sends', () => {
    expect(entry('GROK', 'grok-imagine-video')).toMatchObject({
      videoPerUnitMicroUsd: 70_000,
      supersedesSeededPrice: true,
    });
    expect(entry('GROK', 'grok-imagine-video-1.5')).toMatchObject({
      videoPerUnitMicroUsd: 140_000,
      supersedesSeededPrice: true,
    });
  });

  it('adds Grok 1.5 Lite with its bare row at the 720p price', () => {
    expect(entry('GROK', 'grok-imagine-video-1.5-lite')?.videoPerUnitMicroUsd).toBe(30_000);
  });

  it('never prices a size cheaper than the next smaller size of the same model', () => {
    const heightOf = (modelKey: string): number =>
      Number.parseInt(modelKey.split('@')[1] ?? '0', 10);
    for (const model of [
      'grok-imagine-video',
      'grok-imagine-video-1.5',
      'grok-imagine-video-1.5-lite',
    ]) {
      const prices = MODEL_COST_SEED_ENTRIES.filter(
        (e) => e.provider === 'GROK' && e.modelKey.startsWith(`${model}@`),
      )
        .sort((x, y) => heightOf(x.modelKey) - heightOf(y.modelKey))
        .map((row) => row.videoPerUnitMicroUsd ?? 0);
      expect(prices, model).toEqual([...prices].sort((x, y) => x - y));
    }
  });
});

describe('music, speech, transcription and decision rows', () => {
  it('prices Lyria 4 at $0.10 a request', () => {
    expect(entry('GEMINI', 'lyria-4')?.imagePerUnitMicroUsd).toBe(100_000);
  });

  it.each([
    ['elevenlabs/eleven-v4-turbo', 40],
    ['elevenlabs/eleven-v4', 80],
    ['x-ai/grok-voice-tts-1.0', 15],
    ['qwen/qwen-audio-3.1-tts-plus', 30],
  ])('prices %s at %i micro-USD a character through OpenRouter', (key, perCharacter) => {
    expect(entry('OPENROUTER', key)).toMatchObject({
      ttsPerCharacterMicroUsd: perCharacter,
      inputPerMillionMicroUsd: 0,
      outputPerMillionMicroUsd: 0,
    });
  });

  it('prices xAI speech called direct at 15 micro-USD a character under our own key', () => {
    expect(entry('GROK', 'grok-tts')).toMatchObject({
      ttsPerCharacterMicroUsd: 15,
      inputPerMillionMicroUsd: 0,
      outputPerMillionMicroUsd: 0,
      replacesFallbackRate: true,
    });
  });

  it('prices every model of image-service speech list and the two Lyria models it can use', () => {
    expect(entry('GROK', 'grok-tts')?.ttsPerCharacterMicroUsd).toBeGreaterThan(0);
    expect(entry('OPENROUTER', 'elevenlabs/eleven-v4-turbo')?.ttsPerCharacterMicroUsd).toBe(40);
    expect(entry('GEMINI', 'gemini-3.8-flash-tts')).toBeDefined();
    expect(entry('GEMINI', 'gemini-3.8-flash-lite-tts')).toBeDefined();
    expect(entry('GEMINI', 'lyria-4')?.imagePerUnitMicroUsd).toBe(100_000);
    expect(entry('GEMINI', 'lyria-3.5')?.imagePerUnitMicroUsd).toBe(80_000);
  });

  it.each([
    ['GEMINI', 'gemini-transcribe-1', 54],
    ['OPENAI', 'gpt-transcribe', 75],
    ['GROQ', 'whisper-large-v3-turbo', 12],
    ['GROQ', 'whisper-large-v3', 31],
    ['GROK', 'grok-voice-transcribe-2.0', 28],
  ])('prices %s %s at %i micro-USD a second of audio, rounded up', (provider, key, perSecond) => {
    expect(entry(provider, key)).toMatchObject({
      audioPerUnitMicroUsd: perSecond,
      inputPerMillionMicroUsd: 0,
      outputPerMillionMicroUsd: 0,
    });
  });

  it.each(['gemini-decision-2', 'gemini-decision-1'])(
    'prices %s at $0.10 per 1M input tokens',
    (key) => {
      expect(entry('GEMINI', key)).toMatchObject({
        inputPerMillionMicroUsd: 100_000,
        replacesFallbackRate: true,
      });
    },
  );
});

describe('seed v22 shape', () => {
  it('holds every new rate as a non-negative integer and prices each row by something', () => {
    for (const row of MODEL_COST_NEW_ENTRIES_V22) {
      const unit =
        row.videoPerUnitMicroUsd ??
        row.imagePerUnitMicroUsd ??
        row.audioPerUnitMicroUsd ??
        row.ttsPerCharacterMicroUsd ??
        row.inputPerMillionMicroUsd;
      expect(Number.isInteger(unit), row.modelKey).toBe(true);
      expect(unit, row.modelKey).toBeGreaterThan(0);
    }
  });

  it('adds no model twice, in this list or against the rest of the seed', () => {
    const keys = MODEL_COST_NEW_ENTRIES_V22.map((row) => `${row.provider}:${row.modelKey}`);
    expect(new Set(keys).size).toBe(keys.length);
    const all = MODEL_COST_SEED_ENTRIES.map((row) => `${row.provider}:${row.modelKey}`);
    expect(new Set(all).size).toBe(all.length);
  });

  it('corrects only rows the seed already has', () => {
    for (const correction of MODEL_COST_CORRECTIONS_V22) {
      expect(entry(correction.provider, correction.modelKey)).toBeDefined();
    }
  });
});
