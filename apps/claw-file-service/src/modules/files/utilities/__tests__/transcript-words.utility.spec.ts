import { describe, expect, it } from 'vitest';
import {
  parseOffsetMs,
  readGeminiTranscribe,
  segmentsFromWords,
  wordsFromOpenAi,
} from '../transcript-words.utility';

describe('parseOffsetMs', () => {
  it.each([
    ['0.120s', 120],
    ['12s', 12_000],
    ['3661.5s', 3_661_500],
  ])('%s -> %i ms', (offset, ms) => {
    expect(parseOffsetMs(offset)).toBe(ms);
  });

  it.each([undefined, '', '1.2', '-1s', 'abcs', '1.2.3s'])('%s is not a time', (offset) => {
    expect(parseOffsetMs(offset)).toBeNull();
  });
});

describe('readGeminiTranscribe', () => {
  it('drops a word with a missing or reversed time instead of guessing one', () => {
    const { words } = readGeminiTranscribe({
      steps: [
        {
          content: [
            {
              type: 'text',
              text: 'a b c',
              annotations: [
                { type: 'word_info', text: 'a', start_offset: '0s', end_offset: '1s' },
                { type: 'word_info', text: 'b', start_offset: '2s' },
                { type: 'word_info', text: 'c', start_offset: '5s', end_offset: '4s' },
                { type: 'other', text: 'd', start_offset: '0s', end_offset: '1s' },
              ],
            },
          ],
        },
      ],
    });

    expect(words).toEqual([{ startMs: 0, endMs: 1000, text: 'a' }]);
  });

  it('ignores non-text content and joins several text parts', () => {
    const { text } = readGeminiTranscribe({
      steps: [
        {
          content: [
            { type: 'thought', text: 'hidden' },
            { type: 'text', text: 'one' },
            { type: 'text', text: 'two' },
          ],
        },
      ],
    });

    expect(text).toBe('one\ntwo');
  });
});

describe('wordsFromOpenAi', () => {
  it('turns seconds into whole milliseconds and drops unusable words', () => {
    expect(
      wordsFromOpenAi([
        { word: ' hi ', start: 0.1234, end: 0.5 },
        { word: '', start: 1, end: 2 },
        { word: 'x', start: 3 },
        { word: 'y', start: 4, end: 3 },
      ]),
    ).toEqual([{ startMs: 123, endMs: 500, text: 'hi' }]);
    expect(wordsFromOpenAi(undefined)).toEqual([]);
  });
});

describe('segmentsFromWords', () => {
  const w = (text: string, startMs: number, endMs: number) => ({ text, startMs, endMs });

  it('ends a segment at sentence punctuation', () => {
    expect(segmentsFromWords([w('Hi.', 0, 400), w('Bye', 500, 900)])).toEqual([
      { startMs: 0, endMs: 400, text: 'Hi.' },
      { startMs: 500, endMs: 900, text: 'Bye' },
    ]);
  });

  it('ends a segment at a long silence', () => {
    expect(segmentsFromWords([w('a', 0, 100), w('b', 2000, 2100)])).toHaveLength(2);
  });

  it('ends a segment at the word limit and ends on an Arabic question mark', () => {
    const many = Array.from({ length: 31 }, (_, i) => w('x', i * 100, i * 100 + 50));
    expect(segmentsFromWords(many).map((s) => s.text.split(' ').length)).toEqual([30, 1]);
    expect(segmentsFromWords([w('لماذا\u061F', 0, 100), w('نعم', 150, 300)])).toHaveLength(2);
  });

  it('returns nothing for no words', () => {
    expect(segmentsFromWords([])).toEqual([]);
  });
});
