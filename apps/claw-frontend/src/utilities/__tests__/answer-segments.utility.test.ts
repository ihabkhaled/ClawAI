import { describe, expect, it } from 'vitest';

import { ANSWER_SEGMENT_MAX_COUNT } from '@/constants/answer-segment.constants';
import {
  applyAnswerSegment,
  readAnswerSegments,
  readLaneAnswerSegments,
} from '@/utilities/answer-segments.utility';

describe('readAnswerSegments', () => {
  it('numbers the stored texts in order and drops blanks and non-strings', () => {
    expect(readAnswerSegments({ answerSegments: ['First', '  ', 7, null, 'Second'] })).toEqual([
      { index: 0, text: 'First' },
      { index: 1, text: 'Second' },
    ]);
  });

  it.each([null, undefined, {}, { answerSegments: 'First' }, { answerSegments: { 0: 'First' } }])(
    'reads nothing from %o',
    (metadata) => {
      expect(readAnswerSegments(metadata)).toEqual([]);
    },
  );

  it('shows no more than the cap', () => {
    const stored = Array.from({ length: ANSWER_SEGMENT_MAX_COUNT + 5 }, (_, i) => `s${String(i)}`);
    expect(readAnswerSegments({ answerSegments: stored })).toHaveLength(ANSWER_SEGMENT_MAX_COUNT);
  });
});

describe('readLaneAnswerSegments', () => {
  const message = { metadata: { answerSegments: ['Stored'] } };

  it('prefers the lane result over its stored message', () => {
    expect(readLaneAnswerSegments({ answerSegments: ['Lane'], message })).toEqual([
      { index: 0, text: 'Lane' },
    ]);
  });

  it('falls back to the stored message, and to nothing', () => {
    expect(readLaneAnswerSegments({ message })).toEqual([{ index: 0, text: 'Stored' }]);
    expect(readLaneAnswerSegments({})).toEqual([]);
    expect(readLaneAnswerSegments({ message: { metadata: null } })).toEqual([]);
  });
});

describe('applyAnswerSegment', () => {
  const first = { index: 0, text: 'First' };

  it('keeps index order, also when frames arrive out of order', () => {
    const later = applyAnswerSegment([], { index: 1, text: 'Second' });
    expect(applyAnswerSegment(later, first)).toEqual([first, { index: 1, text: 'Second' }]);
  });

  it('replaces the text of an index it already has', () => {
    expect(applyAnswerSegment([first], { index: 0, text: 'Again' })).toEqual([
      { index: 0, text: 'Again' },
    ]);
  });

  it.each([
    undefined,
    'First',
    { text: 'no index' },
    { index: -1, text: 'x' },
    { index: 1.5, text: 'x' },
    { index: ANSWER_SEGMENT_MAX_COUNT, text: 'x' },
    { index: 1, text: '   ' },
    { index: 1 },
  ])('ignores the malformed frame %o', (frame) => {
    expect(applyAnswerSegment([first], frame)).toEqual([first]);
  });
});
