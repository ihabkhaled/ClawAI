import { FileAction, FileOpType, FilePasswordMode, FileRefusal } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { type ChatMessage, MessageRole } from '../../../generated/prisma';
import { turnIntentField } from '../../chat-messages/utilities/turn-intent.utility';
import { FILE_WORK_LOOK_MAX_MS } from '../constants/file-turn.constants';
import { fileCallLimits, fileWorkProbe, runFileJob } from '../utilities/file-job.utility';
import {
  after,
  buildHarness,
  file,
  type Harness,
  madeNothing,
  reading,
  THREAD,
  USER,
} from './support/file-turn.harness';

/**
 * A surface asks whether a send is file work before it answers. The look must agree with the turn
 * that runs afterwards, and must not do any of its work.
 */
const LINK = 'https://files.test/report.pdf';

function claims(
  harness: Harness,
  content: string,
  intent: ReturnType<typeof reading> | null,
  metadata: object | null = null,
): Promise<boolean> {
  const send = { id: 'draft', threadId: '', role: MessageRole.USER, content, metadata };
  return harness.manager.claims({
    userId: USER,
    threadId: THREAD,
    messages: [...harness.rows, send as unknown as ChatMessage],
    ...(intent === null
      ? {}
      : turnIntentField({ kind: 'FILE', confidence: 0.9, source: 'MODEL', file: intent })),
    isGenerationTurn: false,
    isMediaTurn: false,
  });
}

function untouched(harness: Harness): boolean {
  const { preview, confirm, search } = harness.library;
  return (
    madeNothing(harness) && [preview, confirm, search].every((call) => call.mock.calls.length === 0)
  );
}

describe('asking whether a send is file work', () => {
  it.each([
    ['a conversion', 'png', reading({ action: FileAction.CONVERT, outputFormats: ['png'] })],
    ['a new file', 'ورقة ميزانية', reading({ outputFormats: ['xlsx'], language: 'ar' })],
    ['a link', LINK, reading({ action: FileAction.FETCH, sources: ['LINK1'] })],
    [
      'a search',
      'find my cv',
      reading({ action: FileAction.SEARCH_FILES, library: { name: 'cv' } }),
    ],
    ['a deletion', 'delete it', reading({ action: FileAction.DELETE_FILES, sources: ['FILE1'] })],
    ['a question back', 'convert it', reading({ action: FileAction.ASK, reply: 'To what?' })],
    [
      'a refusal',
      'copy that film',
      reading({ action: FileAction.REFUSE, refusal: FileRefusal.PROTECTED_CONTENT }),
    ],
  ])('says yes to %s and does none of it', async (_name, content, intent) => {
    const harness = after('photo.jpg');

    await expect(claims(harness, content, intent)).resolves.toBe(true);
    expect(untouched(harness)).toBe(true);
  });

  it('does not delete on the "yes" it is asked about', async () => {
    const harness = after('photo.jpg');
    await harness.send(
      'delete it',
      reading({ action: FileAction.DELETE_FILES, sources: ['FILE1'] }),
    );

    await expect(claims(harness, 'yes', null)).resolves.toBe(true);

    expect(harness.library.confirm).not.toHaveBeenCalled();
    expect(harness.stored.has('up-1')).toBe(true);
  });

  it('does not open a file with the password it is asked about', async () => {
    const harness = after('locked.pdf');
    harness.transform.mockResolvedValueOnce([
      { format: 'pdf', ok: false, errorCode: 'PASSWORD_REQUIRED' },
    ] as never);
    const lock = {
      type: FileOpType.PASSWORD,
      mode: FilePasswordMode.REMOVE,
      passwordRef: 'SECRET_1',
    };
    await harness.send(
      'remove the password',
      reading({ action: FileAction.EDIT, outputFormats: ['pdf'], ops: [lock as never] }),
    );
    harness.transform.mockClear();

    await expect(
      claims(harness, 'Winter_88$', null, { answersArchivePassword: true }),
    ).resolves.toBe(true);

    expect(harness.transform).not.toHaveBeenCalled();
  });

  it('ends before the edge cuts the send, whatever a locked archive may take', () => {
    const { timeoutMs } = runFileJob(fileWorkProbe(), () => fileCallLimits(290_000));

    expect(timeoutMs).toBeLessThanOrEqual(FILE_WORK_LOOK_MAX_MS);
    expect(timeoutMs).toBeGreaterThan(0);
  });

  it('does not repack an archive', async () => {
    const harness = after('mine.zip', {
      planner: '{"action":"REPACKAGE","newPassword":"NONE","format":"7z"}',
    });

    await expect(
      claims(
        harness,
        'as 7z',
        reading({ action: FileAction.ARCHIVE, outputFormats: ['7z'], sources: ['FILE1'] }),
      ),
    ).resolves.toBe(true);
    expect(untouched(harness)).toBe(true);
  });

  it.each([
    [
      'talk about a file',
      'thanks, that pdf was great',
      reading({ action: FileAction.ANSWER_ONLY }),
    ],
    ['talk with no reading at all', 'compare tea and coffee', null],
  ])('says no to %s', async (_name, content, intent) => {
    const harness = buildHarness([file('up-1', 'photo.jpg')]);

    await expect(claims(harness, content, intent)).resolves.toBe(false);
    expect(untouched(harness)).toBe(true);
  });
});
