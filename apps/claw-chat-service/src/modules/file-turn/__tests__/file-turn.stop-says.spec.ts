import { describe, expect, it } from 'vitest';

import { FILE_TURN_REPLIES } from '../constants/file-turn-replies.constants';
import { FileTurnOutcomeKind } from '../enums/file-turn-outcome-kind.enum';
import { endedByStop, reply } from '../utilities/file-turn-outcome.utility';
import { fileTurnReply } from '../utilities/file-turn-reply.utility';

const LOCALES = [
  'ar',
  'de',
  'en',
  'es',
  'fa',
  'fr',
  'hi',
  'it',
  'ja',
  'pt',
  'ru',
  'th',
  'zh',
] as const;

const made = { format: 'webm', ok: true, outputs: [{ fileId: 'f-1' }], lossNotes: [], missed: [] };
const stoppedAfter = {
  format: 'mkv',
  ok: false,
  errorCode: 'TIMEOUT',
  errorParams: { reason: 'stopped' },
};

function delivered(results: object[]) {
  return reply(
    fileTurnReply('Here is clip.webm. No MKV file was made.', 0, {
      deliveredFileIds: ['f-1'],
      fileTransform: { results },
    }),
  );
}

describe('a Stop that keeps a finished file', () => {
  it.each(LOCALES)('says in %s that it was stopped, beside the file', (locale) => {
    const kept = endedByStop(delivered([made, stoppedAfter]), locale, 0);

    expect(kept).toMatchObject({ kind: FileTurnOutcomeKind.REPLY });
    const text = kept.kind === FileTurnOutcomeKind.REPLY ? kept.reply.response.content : '';
    expect(text).toContain('Here is clip.webm.');
    expect(text).toContain(FILE_TURN_REPLIES[locale].stoppedPart);
  });

  it('adds nothing when every format was finished before the Stop was read', () => {
    const outcome = delivered([made]);

    expect(endedByStop(outcome, 'en', 0)).toBe(outcome);
  });

  it('keeps the account of deleted files as it is', () => {
    const outcome = reply(
      fileTurnReply('Deleted: a.png.', 0, { fileDelete: { status: 'DELETED', items: [] } }),
    );

    expect(endedByStop(outcome, 'en', 0)).toBe(outcome);
  });
});
