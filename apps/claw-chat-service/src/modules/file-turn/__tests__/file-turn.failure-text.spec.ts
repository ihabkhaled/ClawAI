import { FileErrorCode } from '@claw/shared-types';

import { FILE_TURN_REPLIES } from '../constants/file-turn-replies.constants';
import { failureText } from '../utilities/file-turn-reply.utility';

describe('why no file came out', () => {
  const locales = Object.keys(FILE_TURN_REPLIES) as (keyof typeof FILE_TURN_REPLIES)[];
  const codes = Object.values(FileErrorCode);

  it.each(locales)('is a finished sentence for every reason in %s', (locale) => {
    const unfinished = codes.filter((code) => /[{}]/u.test(failureText(code, locale)));
    expect(unfinished).toEqual([]);
  });

  it.each(['outputFormats', 'inputFiles', 'pages'])('does not call too many %s a size', (limit) => {
    const said = failureText(FileErrorCode.LIMIT_EXCEEDED, 'en', { limit, got: 5, max: 4 });
    expect(said).toBe('That is more than I can do at once (5, the limit is 4). No file was made.');
  });

  it('says a length with its unit', () => {
    const params = { limit: 'durationSec', got: 130, max: 60 };
    expect(failureText(FileErrorCode.LIMIT_EXCEEDED, 'en', params)).toBe(
      'That is more than I can do at once (130 seconds, the limit is 60 seconds). No file was made.',
    );
    const bare = locales.filter((locale) => {
      const said = failureText(FileErrorCode.LIMIT_EXCEEDED, locale, params);
      return said.includes('(130,') || said.includes('(130،') || said.includes('(130、');
    });
    expect(bare).toEqual([]);
  });

  it('still says a file is too large', () => {
    const params = { limit: 'inputBytes', got: 20_000_000, max: 15_000_000 };
    expect(failureText(FileErrorCode.LIMIT_EXCEEDED, 'en', params)).toMatch(
      /larger than the size/u,
    );
    expect(failureText(FileErrorCode.LIMIT_EXCEEDED, 'en')).toMatch(/larger than the size/u);
  });

  it.each(locales)('fills both numbers in %s', (locale) => {
    const said = failureText(FileErrorCode.LIMIT_EXCEEDED, locale, {
      limit: 'pages',
      got: 512,
      max: 300,
    });
    expect(said).toContain('512');
    expect(said).toContain('300');
    expect(said).not.toMatch(/[{}]/u);
  });

  it('says that a damaged file could not be read', () => {
    expect(failureText(FileErrorCode.SOURCE_CORRUPT, 'en')).toBe(
      'I could not read the file: it is damaged or empty. No file was made.',
    );
  });

  it.each([
    [FileErrorCode.UNSUPPORTED_FORMAT, {}, /cannot do that/u],
    [FileErrorCode.UNSUPPORTED_SOURCE, { reason: 'unsupported_structure' }, /cannot do that/u],
    [FileErrorCode.TARGET_SIZE_UNREACHABLE, {}, /cannot be made that small/u],
    [FileErrorCode.NO_AUDIO_TRACK, {}, /no audio track/u],
    [FileErrorCode.LIMIT_EXCEEDED, { limit: 'upscaleFactor', got: 8 }, /cannot do that/u],
  ])('never tells someone to try %s again, or that it is a size', (code, params, words) => {
    const said = failureText(code, 'en', params);
    expect(said).toMatch(words);
    expect(said).toMatch(/No file was made\./u);
    expect(said).not.toMatch(/again|size limit/iu);
  });

  it('asks what to change when the place is not in the file, rather than to try again', () => {
    for (const reason of ['target_not_found', 'target_ambiguous', 'bad_plan']) {
      const said = failureText(FileErrorCode.CONVERSION_FAILED, 'en', { reason });
      expect(said).toContain('Say which text or cell to change');
    }
  });
});
