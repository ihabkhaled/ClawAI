import { FileErrorCode, FileFormat } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { cancelledFileReply } from '../../chat-messages/utilities/file-refusal.utility';
import { FILE_TURN_REPLIES } from '../constants/file-turn-replies.constants';
import type { FileTransformResult } from '../types/file-transform.types';
import { failureText, resultsReply } from '../utilities/file-turn-reply.utility';

const LOCALES = Object.keys(FILE_TURN_REPLIES) as (keyof typeof FILE_TURN_REPLIES)[];
const made = (format: FileFormat): FileTransformResult => ({
  format,
  ok: true,
  outputs: [{ fileId: 'f', filename: `a.${format}`, mimeType: 'x/y', sizeBytes: 1, format }],
  lossNotes: [],
  missed: [],
});
const lost = (
  format: FileFormat,
  errorCode: FileErrorCode,
  reason?: string,
): FileTransformResult => ({
  format,
  ok: false,
  errorCode,
  ...(reason === undefined ? {} : { errorParams: { reason } }),
});

describe('one format came out and another did not', () => {
  it.each(LOCALES)(
    '%s: names the formats that are missing and never the sentence about no file',
    (locale) => {
      const { response } = resultsReply(
        [
          made(FileFormat.MP3),
          lost(FileFormat.OGG, FileErrorCode.TIMEOUT, 'stopped'),
          lost(FileFormat.WAV, FileErrorCode.TIMEOUT, 'stopped'),
          lost(FileFormat.FLAC, FileErrorCode.BUSY),
        ],
        [],
        locale,
        0,
      );

      // The card under the reply has the reason of each format; a sentence about "no file" would contradict the file.
      const { done, notMade } = FILE_TURN_REPLIES[locale];
      expect(response.content).toBe(
        [done.replace('{name}', 'a.mp3'), notMade.replace('{format}', 'OGG, WAV, FLAC')].join(' '),
      );
      expect(response.content).not.toContain(FILE_TURN_REPLIES[locale].stopped);
      expect(response.content).not.toContain(failureText(FileErrorCode.BUSY, locale));
    },
  );

  it('nothing came out: the reason alone', () => {
    const { response } = resultsReply([lost(FileFormat.OGG, FileErrorCode.BUSY)], [], 'en', 0);

    expect(response.content).toBe(FILE_TURN_REPLIES.en.busy);
  });
});

describe('a file whose writing was stopped', () => {
  it.each(LOCALES)('%s: says so, never an empty answer', (locale) => {
    expect(cancelledFileReply(0, false, locale)).toMatchObject({
      content: FILE_TURN_REPLIES[locale].stopped,
      finishReason: 'cancelled',
    });
  });
});
