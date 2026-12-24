import {
  FileAction,
  FileDestination,
  FileErrorCode,
  FileOpType,
  FilePasswordMode,
} from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { FILE_TURN_REPLIES } from '../constants/file-turn-replies.constants';
import {
  after,
  buildHarness,
  file,
  jobOf,
  madeNothing,
  reading,
  replyOf,
  USER,
} from './support/file-turn.harness';

/** Turns that wait for a yes or a password before anything happens. Every password is made up. */
const PASSWORD = 'Mango-4821!';
const YOUTUBE = 'https://www.youtube.com/watch?v=abc123';

describe('a password', () => {
  const lock = reading({
    action: FileAction.EDIT,
    outputFormats: ['same'],
    ops: [{ type: FileOpType.PASSWORD, mode: FilePasswordMode.ADD, passwordRef: 'SECRET_1' }],
  });

  it('is asked for, used once, and appears in no reply and no reading', async () => {
    const harness = after('contract.pdf');
    const asked = await harness.send('lock it with a password', lock);
    expect(replyOf(asked).response.content).toBe(FILE_TURN_REPLIES.en.askNewPassword);

    const done = await harness.send(PASSWORD, null, { metadata: { answersArchivePassword: true } });

    expect(jobOf(harness)).toMatchObject({
      ops: [{ type: FileOpType.PASSWORD, mode: FilePasswordMode.ADD, passwordRef: 'SECRET_1' }],
      secrets: { SECRET_1: PASSWORD },
    });
    expect(JSON.stringify([replyOf(asked), replyOf(done)])).not.toContain(PASSWORD);
    expect(JSON.stringify(harness.askPlanner.mock.calls)).not.toContain(PASSWORD);
  });

  it('is asked for again when the file says it is wrong', async () => {
    const harness = after('locked.pdf', { jobError: FileErrorCode.WRONG_PASSWORD });
    const intent = reading({ action: FileAction.CONVERT, outputFormats: ['png'] });
    const first = await harness.send('png', intent);
    expect(replyOf(first).response.content).toBe(FILE_TURN_REPLIES.en.wrongPassword);

    const second = await harness.send(PASSWORD, null);

    expect(jobOf(harness, 1)).toMatchObject({ secrets: { SECRET_1: PASSWORD } });
    expect(replyOf(second).response.content).toBe(FILE_TURN_REPLIES.en.wrongPassword);
  });
});

describe('deleting files', () => {
  const ask = reading({ action: FileAction.DELETE_FILES, sources: ['FILE1'] });

  it.each([
    ['yes', true],
    ['نعم', true],
    ['はい', true],
    ['no', false],
    ['لا', false],
  ])('waits for an answer; "%s" settles it', async (answer, confirmed) => {
    const harness = after('old.pdf');

    const asked = await harness.send('delete that file', ask);

    expect(replyOf(asked).metadata['fileDelete']).toMatchObject({
      status: 'NEEDS_CONFIRM',
      items: [{ fileId: 'up-1', filename: 'old.pdf' }],
    });
    expect(harness.library.confirm).not.toHaveBeenCalled();
    expect(JSON.stringify(harness.rows)).not.toContain('confirm-me');

    const cardRow = harness.rows.at(-1);
    await harness.send(answer, null);

    expect(harness.library.confirm).toHaveBeenCalledTimes(confirmed ? 1 : 0);
    expect(cardRow?.metadata).toMatchObject({
      fileDelete: { status: confirmed ? 'DELETED' : 'CANCELLED' },
    });
  });

  it('a yes after the time is up deletes nothing and says so', async () => {
    const harness = after('old.pdf');
    await harness.send('delete that file', ask);
    harness.expireDeletes();

    const outcome = await harness.send('yes', null);

    expect(harness.library.confirm).not.toHaveBeenCalled();
    expect(replyOf(outcome).response.content).toBe(FILE_TURN_REPLIES.en.deleteExpired);
  });

  it('a yes with a condition is not a yes', async () => {
    const harness = after('old.pdf');
    await harness.send('delete that file', ask);

    await harness.send(
      'yes but tell me what is in it first',
      reading({ action: FileAction.ANSWER_ONLY }),
    );

    expect(harness.library.confirm).not.toHaveBeenCalled();
  });

  it('never means every file', async () => {
    const harness = after('old.pdf');

    const outcome = await harness.send('delete', reading({ action: FileAction.DELETE_FILES }));

    expect(harness.library.preview).not.toHaveBeenCalled();
    expect(replyOf(outcome).response.content).toBe(FILE_TURN_REPLIES.en.foundNone);
  });
});

describe('sending and finding files', () => {
  it('prepares a card and sends nothing itself', async () => {
    const harness = after('report.pdf');

    const outcome = await harness.send(
      'email it to me',
      reading({
        action: FileAction.SEND_FILE,
        sources: ['FILE1'],
        destination: FileDestination.EMAIL,
      }),
    );

    expect(replyOf(outcome).metadata['fileSend']).toEqual({
      fileId: 'up-1',
      channel: FileDestination.EMAIL,
      filename: 'report.pdf',
    });
    expect(madeNothing(harness)).toBe(true);
  });

  it('asks which one when a name matches several, and takes the number', async () => {
    const found = [file('r1', 'report jan.pdf'), file('r2', 'report feb.pdf')];
    const harness = buildHarness(found, { found });
    await harness.send(
      'send my report to drive',
      reading({
        action: FileAction.SEND_FILE,
        library: { name: 'report' },
        destination: FileDestination.DRIVE,
      }),
    );

    const outcome = await harness.send('2', null);

    expect(replyOf(outcome).metadata['fileSend']).toEqual({
      fileId: 'r2',
      channel: FileDestination.DRIVE,
      filename: 'report feb.pdf',
    });
  });

  it('lists what it finds as files', async () => {
    const harness = buildHarness([], { found: [file('r1', 'taxes.xlsx')] });

    const outcome = await harness.send(
      'where is my tax sheet',
      reading({ action: FileAction.SEARCH_FILES, library: { name: 'tax' } }),
    );

    expect(replyOf(outcome).metadata['deliveredFileIds']).toEqual(['r1']);
  });
});

describe('the sound or picture of a platform link', () => {
  const intent = reading({
    action: FileAction.CONVERT,
    sources: ['LINK1'],
    outputFormats: ['mp3'],
  });

  it('is fetched only after the user says they may copy it, asked once per link', async () => {
    const harness = buildHarness();
    const asked = await harness.send(`${YOUTUBE} mp3`, intent);
    expect(replyOf(asked).response.content).toBe(
      FILE_TURN_REPLIES.en.rightsAsk.replace('{format}', 'MP3'),
    );
    expect(harness.media).not.toHaveBeenCalled();

    const done = await harness.send('yes, it is my own video', null);
    await harness.send(`${YOUTUBE} mp3 again`, intent);

    expect(harness.media).toHaveBeenCalledTimes(2);
    expect(harness.media.mock.calls.at(0)?.at(0)).toMatchObject({
      userId: USER,
      url: YOUTUBE,
      format: 'mp3',
      rightsConfirmed: true,
    });
    expect(replyOf(done).metadata['deliveredFileIds']).toEqual(['media-1']);
    expect(replyOf(done).response.content).toContain(FILE_TURN_REPLIES.en.noSummary);
  });

  it('is left alone after a no', async () => {
    const harness = buildHarness();
    await harness.send(`${YOUTUBE} mp3`, intent);

    const outcome = await harness.send('no', null);

    expect(replyOf(outcome).response.content).toBe(FILE_TURN_REPLIES.en.rightsNo);
    expect(harness.media).not.toHaveBeenCalled();
  });

  it('passes on the sentence of a refusal and claims no file', async () => {
    const harness = buildHarness([], {
      media: { ok: false, code: 'TOO_LONG', message: 'Videos up to 60 seconds only.' },
    });
    await harness.send(`${YOUTUBE} mp3`, intent);

    const outcome = await harness.send('yes', null);

    expect(replyOf(outcome).response.content).toBe('Videos up to 60 seconds only.');
    expect(replyOf(outcome).metadata['deliveredFileIds']).toBeUndefined();
  });
});
