import { describe, expect, it } from 'vitest';

import { userTypedMediaUrls } from '../user-media-url.utility';

describe('userTypedMediaUrls (ADR-251): what research may transcribe', () => {
  it('returns the direct audio and video links of the user message', () => {
    expect(
      userTypedMediaUrls(
        'Listen to https://media.example.org/a.mp3?x=1 and https://media.example.org/b.MP4, ' +
          'then read https://example.org/page',
      ),
    ).toEqual(['https://media.example.org/a.mp3?x=1', 'https://media.example.org/b.MP4']);
  });

  it('ignores pages, watch links and anything without a media extension', () => {
    expect(
      userTypedMediaUrls('https://www.youtube.com/watch?v=abc https://example.org/mp3 mp3.org'),
    ).toEqual([]);
  });

  it('is bounded', () => {
    const many = Array.from(
      { length: 9 },
      (_, index) => `https://media.example.org/${String(index)}.wav`,
    ).join(' ');
    expect(userTypedMediaUrls(many)).toHaveLength(4);
  });
});
