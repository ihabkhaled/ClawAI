// What a chat about archives goes on with: the archive just made, its password, the request a question
// interrupted. Every password is made up.

import {
  ArchiveOperationAction,
  ArchiveOutputFormat,
  ArchiveOutputProtection,
  ArchiveResultCode,
  FileAction,
  type FileIntent,
  type FileOp,
  FileOpType,
  FilePasswordMode,
} from '@claw/shared-types';
import { vi } from 'vitest';

import { type ChatMessage, MessageRole } from '../../../../generated/prisma';
import { ArchiveTurnManager } from '../archive-turn.manager';

let made = 0;
const row = (role: MessageRole, content: string, metadata: object | null): ChatMessage => {
  made += 1;
  return { id: `m${String(made)}`, role, content, metadata } as unknown as ChatMessage;
};
const user = (content: string, fileIds?: string[]): ChatMessage =>
  row(MessageRole.USER, content, fileIds === undefined ? null : { fileIds });
const delivered = (fileId: string): ChatMessage =>
  row(MessageRole.ASSISTANT, 'Here it is.', {
    archiveResult: { code: ArchiveResultCode.DELIVERED },
    deliveredFileIds: [fileId],
  });
const lock = (mode: FilePasswordMode): FileOp => ({
  type: FileOpType.PASSWORD,
  mode,
  passwordRef: 'SECRET_1',
});
const intent = (outputFormats: string[], ops: FileOp[] = []): FileIntent => ({
  action: FileAction.ARCHIVE,
  sources: ['FILE1'],
  outputFormats,
  ops,
  ambiguity: null,
  refusal: null,
  language: 'en',
  confidence: 0.9,
});

describe('ArchiveTurnManager, going on from an earlier turn', () => {
  /** What file-service holds: the name, and whether it is locked. */
  let store: Record<string, { filename: string; locked: boolean }>;
  let planned: object | null;
  let code: ArchiveResultCode;
  let run: ReturnType<typeof vi.fn>;
  let manager: ArchiveTurnManager;

  beforeEach(() => {
    store = {
      up: { filename: 'trip.zip', locked: false },
      other: { filename: 'second.zip', locked: false },
      made: { filename: 'trip-protected.zip', locked: true },
      made7z: { filename: 'trip-protected.7z', locked: true },
      loose: { filename: 'trip.pdf', locked: false },
    };
    planned = null;
    code = ArchiveResultCode.DELIVERED;
    run = vi.fn(async () => ({
      code,
      sourceFilename: 'trip.zip',
      fileCount: 2,
      skippedCount: 0,
      skipped: [],
      sourcePasswordIndex: 0,
      sourceLocked: true,
      ...(code === ArchiveResultCode.DELIVERED
        ? { output: { fileId: 'new', filename: 'new.zip', sizeBytes: 1, encrypted: false } }
        : {}),
    }));
    manager = new ArchiveTurnManager(
      {
        run,
        state: vi.fn(async (fileId: string) => {
          const found = store[fileId];
          return found === undefined
            ? null
            : {
                isArchive: /\.(?:zip|7z)$/u.test(found.filename),
                ingestionStatus: 'COMPLETED',
                ...found,
              };
        }),
      } as never,
      {
        askPlanner: vi.fn(
          async (_prompt: string, _tokens: number, parse: (raw: string) => unknown) =>
            planned === null ? null : parse(JSON.stringify(planned)),
        ),
      } as never,
    );
  });

  const go = async (
    messages: ChatMessage[],
    step?: { fileId: string; intent: FileIntent },
    more: object = {},
  ): Promise<Awaited<ReturnType<ArchiveTurnManager['handle']>>> =>
    manager.handle({ userId: 'u', threadId: 't', messages, ...(step && { step }), ...more });
  const call = (): Record<string, unknown> => run.mock.calls.at(-1)?.[0] as never;

  const lockedChat = (): ChatMessage[] => [
    user('zip it with password Lion#77', ['up']),
    delivered('made'),
  ];

  it('packs the archive routing named, not the newest upload', async () => {
    planned = { action: 'REPACKAGE', newPassword: null, format: '7Z' };
    await go([user('keep', ['up']), user('and this', ['other']), user('make the first one 7z')], {
      fileId: 'up',
      intent: intent(['7z']),
    });
    expect(call()).toMatchObject({ fileId: 'up', format: ArchiveOutputFormat.SEVEN_ZIP });
  });

  it('keeps the lock of the archive it made when only the type changes', async () => {
    planned = { action: 'REPACKAGE', newPassword: null, format: '7Z' };
    await go([...lockedChat(), user('7z')], { fileId: 'made', intent: intent(['7z']) });
    expect(call()).toMatchObject({
      fileId: 'made',
      protection: ArchiveOutputProtection.SOURCE,
      passwords: expect.arrayContaining(['Lion#77']),
    });
  });

  it.each([
    'remove the password',
    '7z without a password',
    'شيل الباسورد',
    'من غير باسورد',
    'mn 8er password',
    'ohne Passwort bitte',
    'sin contraseña',
    'enlève le mot de passe',
    'togli la password',
    'sem senha',
    'убери пароль',
    '去掉密码',
    'パスワードなしで',
    'बिना पासवर्ड के',
    'بدون رمز',
    'ไม่เอารหัสผ่าน',
  ])('takes the lock off when asked: %s', async (words) => {
    planned = { action: 'REPACKAGE', newPassword: null, format: null };
    await go([...lockedChat(), user(words)], { fileId: 'made', intent: intent(['same']) });
    expect(call()).toMatchObject({ protection: ArchiveOutputProtection.NONE });
  });

  it.each(["don't remove the password, just 7z", 'keep the password'])(
    'keeps the lock when asked to: %s',
    async (words) => {
      planned = { action: 'REPACKAGE', newPassword: null, format: null };
      await go([...lockedChat(), user(words)], { fileId: 'made', intent: intent(['7z']) });
      expect(call()).toMatchObject({ protection: ArchiveOutputProtection.SOURCE });
    },
  );

  it('takes it off when the model says so in any words', async () => {
    planned = { action: 'REPACKAGE', newPassword: 'REMOVE', format: null };
    await go([...lockedChat(), user('سيبها مفتوحة')], { fileId: 'made', intent: intent(['same']) });
    expect(call()).toMatchObject({ protection: ArchiveOutputProtection.NONE });
  });

  it('keeps the type of a 7z when none is named', async () => {
    planned = { action: 'REPACKAGE', newPassword: 'REMOVE', format: null };
    await go([...lockedChat(), delivered('made7z'), user('remove the password')], {
      fileId: 'made7z',
      intent: intent(['same'], [lock(FilePasswordMode.REMOVE)]),
    });
    expect(call()).toMatchObject({ format: ArchiveOutputFormat.SEVEN_ZIP });
  });

  it('never loses a lock routing read and the archive model did not', async () => {
    planned = { action: 'REPACKAGE', newPassword: null, format: 'ZIP' };
    await go([user('zip it again, password Sky#500', ['up'])], {
      fileId: 'up',
      intent: intent(['zip'], [lock(FilePasswordMode.ADD)]),
    });
    expect(call()).toMatchObject({
      protection: ArchiveOutputProtection.PASSWORD,
      outputPassword: 'Sky#500',
    });
  });

  it.each([null, { action: 'NONE' }])(
    'goes by routing when the model has no plan: %o',
    async (plan) => {
      planned = plan;
      store['up'] = { filename: 'trip.zip', locked: true };
      code = ArchiveResultCode.PASSWORD_REQUIRED;
      const messages = [user('fok el zip da', ['up'])];
      const asked = await go(messages, { fileId: 'up', intent: intent([]) });
      expect(call()).toMatchObject({ action: ArchiveOperationAction.EXTRACT });

      // The answer goes on with that request, whatever its words were.
      code = ArchiveResultCode.DELIVERED;
      const { reply } = asked ?? { reply: null };
      const answer = row(MessageRole.ASSISTANT, 'locked', reply?.metadata ?? null);
      await go([...messages, answer, user('el password Tiger#2024')]);
      expect(call()).toMatchObject({
        fileId: 'up',
        action: ArchiveOperationAction.EXTRACT,
        protection: ArchiveOutputProtection.NONE,
        passwords: expect.arrayContaining(['Tiger#2024']),
      });
    },
  );

  it('locks with the password of the interrupted request, never with a wrong guess', async () => {
    store['up'] = { filename: 'trip.zip', locked: true };
    code = ArchiveResultCode.PASSWORD_REQUIRED;
    const messages = [user('e3mel el zip tany b password Sky#500', ['up'])];
    for (const guess of ['Wrong#1', 'Tiger#2024']) {
      const asked = await go(
        messages,
        messages.length === 1
          ? { fileId: 'up', intent: intent(['zip'], [lock(FilePasswordMode.ADD)]) }
          : undefined,
      );
      const metadata = asked?.reply?.metadata ?? null;
      expect(JSON.stringify(metadata)).not.toMatch(/Sky|Wrong|Tiger/u);
      messages.push(row(MessageRole.ASSISTANT, 'locked', metadata), user(guess));
      code = ArchiveResultCode.WRONG_PASSWORD;
    }
    await go(messages);
    expect(call()).toMatchObject({
      action: ArchiveOperationAction.REPACKAGE,
      protection: ArchiveOutputProtection.PASSWORD,
      outputPassword: 'Sky#500',
    });
  });

  it.each([
    ['٤٨٢١', '4821'],
    ['۴۸۲۱', '4821'],
    ['४८२१', '4821'],
  ])('tries %s as %s too', async (typed, plain) => {
    store['up'] = { filename: 'trip.zip', locked: true };
    const asked = row(MessageRole.ASSISTANT, 'locked', {
      archiveResult: { code: ArchiveResultCode.PASSWORD_REQUIRED },
    });
    planned = { action: 'EXTRACT', newPassword: null, format: null };
    await go([user('unzip', ['up']), asked, user(typed)]);
    expect(call()['passwords']).toEqual([typed, plain]);
  });

  it.each([
    ['REPACKAGE', true],
    ['EXTRACT', false],
  ])('says that a new archive of a locked one has no password: %s', async (action, isSaid) => {
    store['up'] = { filename: 'trip.7z', locked: true };
    planned = { action, newPassword: null, format: 'ZIP' };
    const outcome = await go([user('zip, it opens with password Tiger#2024', ['up'])]);
    expect(outcome?.reply?.response.content.includes('It has no password.')).toBe(isSaid);
    expect(outcome?.reply?.metadata['archiveResult']).toMatchObject({ lostLock: isSaid });
  });

  it.each([
    ['Tiger#2024', 'Tiger#2024'],
    ['٤٨٢١', '4821'],
  ])('locks the open copy with the password that opened the upload: %s', async (typed, value) => {
    store['open'] = { filename: 'trip.zip', locked: false };
    planned = { action: 'REPACKAGE', newPassword: 'SAME', format: 'ZIP' };
    const asked = row(MessageRole.ASSISTANT, 'locked', {
      archiveResult: { code: ArchiveResultCode.PASSWORD_REQUIRED },
    });
    const chat = [user('unzip', ['up']), asked, user(typed), delivered('open')];
    await go([...chat, user('اضغطه تاني بنفس الباسورد')], {
      fileId: 'open',
      intent: intent(['zip']),
    });
    expect(call()).toMatchObject({
      fileId: 'open',
      protection: ArchiveOutputProtection.PASSWORD,
      outputPassword: value,
    });
  });

  it.each([['SAME'], ['UNSPECIFIED'], [null]])(
    'locks an unpacked copy with the password he packed it with (model: %s)',
    async (newPassword) => {
      store['open'] = { filename: 'archive-repacked.zip', locked: false };
      planned = { action: 'REPACKAGE', newPassword };
      const packed = row(MessageRole.ASSISTANT, 'Here it is.', { deliveredFileIds: ['made'] });
      const chat = [user('zip with password Moon#66', ['loose']), packed];
      await go([...chat, user('طلعهم تاني'), delivered('open'), user('اقفلها بنفس الباسورد')], {
        fileId: 'open',
        intent: intent(['same'], [lock(FilePasswordMode.ADD)]),
      });
      expect(call()).toMatchObject({
        fileId: 'open',
        protection: ArchiveOutputProtection.PASSWORD,
        outputPassword: 'Moon#66',
      });
    },
  );

  it.each([
    'lock it, but not the same password',
    "protect it, don't use the same password",
    'اقفلها بس مش بنفس الباسورد',
    'اقفله بغير نفس كلمة السر',
    'e2felo bas msh nafs el password',
    'protégela pero no con la misma clave',
    'protège-le, mais pas le même mot de passe',
    '加密，不要用同样的密码',
    'lock karo, wahi nahi, वही पासवर्ड नहीं',
  ])('asks for the new one when it is not the same: %s', async (said) => {
    store['open'] = { filename: 'archive-repacked.zip', locked: false };
    planned = { action: 'REPACKAGE', newPassword: 'UNSPECIFIED' };
    const chat = [user('zip with password Moon#66', ['loose']), delivered('open'), user(said)];
    await go(chat, { fileId: 'open', intent: intent(['same'], [lock(FilePasswordMode.ADD)]) });
    expect(call()).toMatchObject({ protection: ArchiveOutputProtection.PASSWORD });
    expect(call()).not.toHaveProperty('outputPassword');
  });

  it.each([
    'no same password',
    'لا نفس الباسورد',
    'غير النوع بنفس الباسورد',
    'اقفل المشروع بنفس الباسورد',
    'lock it, same password',
  ])('still takes the same one: %s', async (said) => {
    store['open'] = { filename: 'archive-repacked.zip', locked: false };
    planned = { action: 'REPACKAGE', newPassword: 'UNSPECIFIED' };
    const chat = [user('zip with password Moon#66', ['loose']), delivered('open'), user(said)];
    await go(chat, { fileId: 'open', intent: intent(['same'], [lock(FilePasswordMode.ADD)]) });
    expect(call()).toMatchObject({ outputPassword: 'Moon#66' });
  });

  it('takes the archive it made last when routing read nothing', async () => {
    planned = null;
    await go([...lockedChat(), user('convert to 7z same password')], undefined, {
      withDelivered: true,
    });
    expect(call()).toMatchObject({ fileId: 'made', protection: ArchiveOutputProtection.SOURCE });
  });
});
