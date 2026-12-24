import { FileAction, type FileSourceHandle } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { FILE_TURN_REPLIES } from '../constants/file-turn-replies.constants';
import { buildHarness, file, reading, replyOf, USER } from './support/file-turn.harness';

const away = (harness: ReturnType<typeof buildHarness>): void => {
  harness.library.info.mockRejectedValue(new Error('ECONNREFUSED') as never);
};

describe('a file that cannot be looked up because file-service is away', () => {
  it('stays in the list routing reads, so the request is not taken for a new file', async () => {
    const harness = buildHarness([file('photo-1', 'photo.png')]);
    await harness.send('hello', null, { fileIds: ['photo-1'] });
    away(harness);

    const { items } = await harness.refs.manifest(USER, harness.rows);

    expect(items.map((item) => item.handle)).toEqual(['ATT1']);
  });

  it.each<[string, FileSourceHandle[]]>([
    ['named', ['ATT1']],
    ['not named', []],
  ])('is not asked for again when it is %s', async (_name, sources) => {
    const harness = buildHarness([file('photo-1', 'photo.png')]);
    away(harness);

    const answer = replyOf(
      await harness.send(
        'as pdf',
        reading({ action: FileAction.CONVERT, outputFormats: ['pdf'], sources }),
        { fileIds: ['photo-1'] },
      ),
    );

    expect(answer.response.content).toBe(FILE_TURN_REPLIES.en.unavailable);
    expect(harness.reserveFeature).not.toHaveBeenCalled();
  });
});
