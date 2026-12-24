// "Unzip" hands over the files one by one. What "zip it again" and "same password" mean after that.
// Every password is made up.

import {
  ArchiveResultCode,
  FileAction,
  type FileIntent,
  type FileOp,
  FileOpType,
  FilePasswordMode,
} from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { MessageRole } from '../../../generated/prisma';
import { buildHarness, file, type Harness, jobOf, reading } from './support/file-turn.harness';

const pack = (outputFormats: string[], sources: string[] = ['FILE1']): FileIntent =>
  reading({
    action: FileAction.ARCHIVE,
    sources: sources as FileIntent['sources'],
    outputFormats,
    ops: [],
  });
const addLock: FileOp = {
  type: FileOpType.PASSWORD,
  mode: FilePasswordMode.ADD,
  passwordRef: 'SECRET_1',
};

/** A locked zip was opened with this password and its three files were handed over. */
function unpacked(password = 'Tiger#2024'): Harness {
  const chat = buildHarness([
    file('up-1', 'trip.zip'),
    file('in-1', 'notes.txt'),
    file('in-2', 'photo.png'),
    file('in-3', 'bill.pdf'),
  ]);
  chat.say(MessageRole.USER, 'unzip', { fileIds: ['up-1'] });
  chat.say(MessageRole.ASSISTANT, 'It is password-protected. Send me its password.', {
    archiveResult: { code: ArchiveResultCode.PASSWORD_REQUIRED },
  });
  chat.say(MessageRole.USER, password, { answersArchivePassword: true });
  chat.say(MessageRole.ASSISTANT, 'Here are the 3 files from trip.zip.', {
    archiveResult: { code: ArchiveResultCode.DELIVERED },
    deliveredFileIds: ['in-1', 'in-2', 'in-3'],
  });
  return chat;
}
const packedIds = (chat: Harness): string[] =>
  jobOf(chat, -1)?.sources.map(({ fileId }) => fileId) ?? [];

describe('packing what was just unpacked', () => {
  it.each([
    'zip it again',
    'اضغطهم تاني',
    'اضغطه 7z',
    'edghato tany',
    'zip them back pls',
    'nochmal zippen',
    '再压缩一次',
  ])('takes every file when a model names only the newest: %s', async (said) => {
    const chat = unpacked();
    await chat.send(said, pack(['zip']));
    expect(packedIds(chat)).toEqual(['in-1', 'in-2', 'in-3']);
  });

  // Routing writes "same" as the type of the first file.
  it.each(['same', 'txt'])('makes a zip when a model says the type stays: %s', async (type) => {
    const chat = unpacked();
    await chat.send('اضغطها تاني', pack([type]));
    expect(packedIds(chat)).toEqual(['in-1', 'in-2', 'in-3']);
    expect(jobOf(chat, -1)?.outputFormats).toEqual(['zip']);
  });

  it.each([
    ['zip notes.txt'],
    ['zip the first one'],
    ['zip the txt'],
    ['zip only this one'],
    ['اضغط الصورة'],
  ])('takes one file when he names one: %s', async (said) => {
    const chat = unpacked();
    await chat.send(said, pack(['zip']));
    expect(packedIds(chat)).toEqual(['in-1']);
  });

  it('takes the ones a model picked', async () => {
    const chat = unpacked();
    await chat.send('zip the last two', pack(['zip'], ['FILE2', 'FILE3']));
    expect(packedIds(chat)).toEqual(['in-2', 'in-3']);
  });

  it('leaves another job on the newest file alone', async () => {
    const chat = unpacked();
    await chat.send('pdf', { ...pack(['pdf']), action: FileAction.CONVERT });
    expect(packedIds(chat)).not.toContain('in-2');
  });
});

describe('"the same password" that no model wrote down', () => {
  it.each([
    ['zip', 'Tiger#2024', 'Tiger#2024'],
    ['zip', '٤٨٢١', '4821'],
    ['7z', 'قمر77', 'قمر77'],
  ])('locks the new %s with %s', async (type, typed, value) => {
    const chat = unpacked(typed);
    await chat.send('اضغطه تاني بنفس الباسورد', pack([type]));
    const { ops = [], secrets = {} } = jobOf(chat, -1) ?? {};
    expect(ops).toContainEqual(addLock);
    expect(secrets).toEqual({ SECRET_1: value });
  });

  it('is not used when he wants another one', async () => {
    const chat = unpacked();
    await chat.send('zip again but not the same password', pack(['zip']));
    expect(Object.values(jobOf(chat, -1)?.secrets ?? {})).toEqual([]);
  });

  it('adds no lock to a type that has none', async () => {
    const chat = unpacked();
    await chat.send('jpg same password', {
      ...pack(['jpg'], ['FILE2']),
      action: FileAction.CONVERT,
    });
    expect(jobOf(chat, -1)?.ops ?? []).toEqual([]);
  });
});
