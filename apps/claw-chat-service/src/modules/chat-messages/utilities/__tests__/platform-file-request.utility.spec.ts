import { describe, expect, it } from 'vitest';

import { wantsFileOfPlatformLink } from '../platform-file-request.utility';

const CLIP = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';

describe('a file wanted from a platform link', () => {
  it.each([
    `mp3 ${CLIP}`,
    `${CLIP} mp4`,
    `هات ده mp3 ${CLIP}`,
    `please get me this as an mp3 ${CLIP}`,
  ])('is an order for the file step: %s', (message) => {
    expect(wantsFileOfPlatformLink(message, [CLIP])).toBe(true);
  });

  it.each([
    [`what is this video about? ${CLIP}`, [CLIP]],
    [
      `explain why the speaker in this one prefers mp3 over other formats and who agrees ${CLIP}`,
      [CLIP],
    ],
    ['mp3', []],
    ['pdf https://example.com/guide', ['https://example.com/guide']],
    [`mp3 ${CLIP} https://example.com/a`, [CLIP, 'https://example.com/a']],
  ])('is left to the planner: %s', (message, urls) => {
    expect(wantsFileOfPlatformLink(message, urls)).toBe(false);
  });
});
