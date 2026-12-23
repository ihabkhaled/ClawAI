// A locked file and the passwords this chat already knows. Every password is made up.

import {
  FileAction,
  FileErrorCode,
  type FileFormat,
  type FileIntent,
  type FileOp,
  FileOpType,
  FilePasswordMode,
} from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { MessageRole } from '../../../generated/prisma';
import { FILE_TURN_REPLIES } from '../constants/file-turn-replies.constants';
import {
  buildHarness,
  file,
  type Harness,
  jobOf,
  reading,
  replyOf,
} from './support/file-turn.harness';

const lock = (mode: FilePasswordMode): FileOp => ({
  type: FileOpType.PASSWORD,
  mode,
  passwordRef: 'SECRET_1',
});
const remove = lock(FilePasswordMode.REMOVE);
const edit = (outputFormats: string[], ops: FileOp[] = []): FileIntent =>
  reading({ action: FileAction.EDIT, sources: ['FILE1'], outputFormats, ops });

/** A PDF this chat locked with 77123; the worker opens it with that alone. */
async function lockedHere(): Promise<Harness> {
  const chat = buildHarness([file('up-1', 'bill.pdf')]);
  await chat.send(
    'lock it with password 77123',
    reading({
      action: FileAction.EDIT,
      sources: ['ATT1'],
      outputFormats: ['same'],
      ops: [lock(FilePasswordMode.ADD)],
    }),
    { fileIds: ['up-1'] },
  );
  const work = chat.transform.getMockImplementation();
  chat.transform.mockImplementation(async (job) => {
    const opening = job.ops.find((op) => op.type === FileOpType.PASSWORD && op.mode === 'remove');
    const ref = opening?.type === FileOpType.PASSWORD ? opening.passwordRef : '';
    const given = job.secrets?.[ref];
    const errorCode =
      given === undefined ? FileErrorCode.PASSWORD_REQUIRED : FileErrorCode.WRONG_PASSWORD;
    const isLocked = job.sources.some(({ fileId }) => fileId === 'made-1');
    return (!isLocked || given === '77123') && work !== undefined
      ? work(job)
      : job.outputFormats.map((format: FileFormat) => ({ format, ok: false as const, errorCode }));
  });
  return chat;
}
const said = async (chat: Harness, text: string, intent: FileIntent): Promise<string> =>
  replyOf(await chat.send(text, intent)).response.content;

describe('a file this chat locked', () => {
  it('is unlocked without asking for the password he gave a message ago', async () => {
    const chat = await lockedHere();
    expect(await said(chat, 'شيل الباسورد', edit(['same'], [remove]))).toContain('made-2.pdf');
  });

  it('stays locked when its pages are cut, and nothing is asked', async () => {
    const chat = await lockedHere();
    const pages: FileOp = { type: FileOpType.PAGES, ranges: [{ from: 1, to: 1 }] };
    expect(await said(chat, 'first page only', edit(['same'], [pages]))).toContain('made-2.pdf');
    const { ops = [], secrets = {} } = jobOf(chat, -1) ?? {};
    const lockAgain = ops.find((op) => op.type === FileOpType.PASSWORD && op.mode === 'add');
    expect(lockAgain).toBeDefined();
    expect(Object.values(secrets)).toEqual(['77123']);
  });

  it('is opened and locked again with "the same password", though no model read one', async () => {
    const chat = await lockedHere();
    const pages: FileOp = { type: FileOpType.PAGES, ranges: [{ from: 1, to: 1 }] };
    const text = await said(chat, 'first page, pdf, same password', edit(['pdf'], [pages]));
    expect(text).toContain('made-2.pdf');
    const { ops = [], secrets = {} } = jobOf(chat, -1) ?? {};
    const modes = ops.flatMap((op) => (op.type === FileOpType.PASSWORD ? [op.mode] : []));
    expect(new Set(modes)).toEqual(new Set(['add', 'remove']));
    expect(new Set(Object.values(secrets))).toEqual(new Set(['77123']));
  });

  it('says so when the new type cannot be locked', async () => {
    const chat = await lockedHere();
    const text = await said(chat, 'word', { ...edit(['docx']), action: FileAction.CONVERT });
    expect(text).toContain(FILE_TURN_REPLIES.en.lostLock);
  });

  it('is asked about when nothing this chat knows opens it', async () => {
    const chat = buildHarness([file('up-1', 'bill.pdf')], {
      jobError: FileErrorCode.PASSWORD_REQUIRED,
    });
    chat.say(MessageRole.USER, 'the zip password is Other#55', { fileIds: ['up-1'] });
    chat.say(MessageRole.ASSISTANT, 'Noted.');
    expect(await said(chat, 'unlock it', edit(['same'], [remove]))).toBe(
      FILE_TURN_REPLIES.en.askPassword,
    );
    expect(chat.transform).toHaveBeenCalledTimes(1);
  });
});
