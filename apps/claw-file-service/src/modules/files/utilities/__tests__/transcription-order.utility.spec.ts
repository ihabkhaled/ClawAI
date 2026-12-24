import { describe, expect, it } from 'vitest';
import {
  givesWordTimes,
  isInstructionFollower,
  rankForSegments,
  timedFirst,
  transcriptionProviderOrder,
} from '../transcription-order.utility';

const GEMINI_FIRST = { provider: 'GEMINI', model: 'gemini-transcribe-1' };
const GEMINI_FLASH = { provider: 'GEMINI', model: 'models/gemini-2.5-flash' };
const GROQ = { provider: 'GROQ', model: 'whisper-large-v3-turbo' };
const OPENAI = { provider: 'OPENAI', model: 'gpt-transcribe' };
const LOCAL = { provider: 'LOCAL', model: 'Systran/faster-whisper-small' };

describe('transcriptionProviderOrder', () => {
  it('reads an allowed order and falls back to the default for anything else', () => {
    expect(transcriptionProviderOrder('openai-groq-gemini')).toEqual(['OPENAI', 'GROQ', 'GEMINI']);
    expect(transcriptionProviderOrder('whisper-1')).toEqual(['GEMINI', 'GROQ', 'OPENAI']);
    expect(transcriptionProviderOrder('')).toEqual(['GEMINI', 'GROQ', 'OPENAI']);
  });
});

describe('rankForSegments', () => {
  it('keeps the given order for a plain request and drops nothing', () => {
    const walk = [GEMINI_FIRST, GEMINI_FLASH, GROQ, OPENAI, LOCAL];
    expect(rankForSegments(walk, {})).toEqual(walk);
  });

  it('puts OpenAI after the timed vendors for a video track, and still offers it', () => {
    const ranked = rankForSegments([OPENAI, GEMINI_FIRST, GROQ], { needsSegments: true });
    expect(ranked).toEqual([GEMINI_FIRST, GROQ, OPENAI]);
  });

  it('leaves an OpenAI-only install a way to hear a video track', () => {
    expect(rankForSegments([OPENAI], { needsSegments: true })).toEqual([OPENAI]);
  });
});

describe('timedFirst', () => {
  it('moves the timed ones up in their own order and keeps the rest in theirs', () => {
    const ranked = timedFirst([OPENAI, GEMINI_FLASH, GROQ, GEMINI_FIRST], givesWordTimes);
    expect(ranked).toEqual([GROQ, GEMINI_FIRST, OPENAI, GEMINI_FLASH]);
  });
});

describe('model facts', () => {
  it('knows which models give word times and which follow an instruction', () => {
    expect(givesWordTimes(GEMINI_FIRST)).toBe(true);
    expect(givesWordTimes(OPENAI)).toBe(false);
    expect(givesWordTimes({ provider: 'GEMINI', model: 'models/gemini-transcribe-1' })).toBe(true);
    expect(isInstructionFollower(GEMINI_FLASH)).toBe(true);
    expect(isInstructionFollower(GEMINI_FIRST)).toBe(false);
    expect(isInstructionFollower(GROQ)).toBe(false);
  });
});
