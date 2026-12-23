import { ArchiveResultCode } from '@claw/shared-types';
import { describe, expect, it, vi } from 'vitest';

import { type ChatMessage, MessageRole } from '../../../../generated/prisma';
import { ArchiveTurnManager } from '../archive-turn.manager';

// The archive step answers in the language the user wrote in, and never prints a password (ADR-312).
// Every password here is made up.
const PASSWORD = 'Made#up77';
const row = (
  content: string,
  role: MessageRole = MessageRole.USER,
  fileIds: string[] = [],
): ChatMessage =>
  ({ id: `row-${content.length}`, role, content, metadata: { fileIds } }) as unknown as ChatMessage;

function archives(plan: object, answer: object) {
  const run = vi.fn(async (..._call: unknown[]) => answer);
  const state = async () => ({
    isArchive: true,
    filename: 'Q3.7z',
    ingestionStatus: 'COMPLETED',
    locked: true,
  });
  const askPlanner = async (_prompt: string, _tokens: number, parse: (raw: string) => unknown) =>
    parse(JSON.stringify(plan));
  const manager = new ArchiveTurnManager({ state, run } as never, { askPlanner } as never);
  return (messages: ChatMessage[]) => manager.handle({ userId: 'u1', threadId: 't1', messages });
}

// What chat stored when it asked for the password: the next bare word is the answer to it.
const asked = {
  id: 'row-asked',
  role: MessageRole.ASSISTANT,
  content: 'أرسل كلمة المرور',
  metadata: { archiveResult: { code: ArchiveResultCode.PASSWORD_REQUIRED } },
} as unknown as ChatMessage;

const result = (code: ArchiveResultCode, extra: object = {}) => ({
  code,
  sourceFilename: 'Q3.7z',
  fileCount: 2,
  skippedCount: 0,
  skipped: [],
  sourcePasswordIndex: null,
  sourceLocked: true,
  ...extra,
});

describe('the archive step speaks the language of the user', () => {
  it.each([
    ['فك ضغط الملف', 'ar', /\p{Script=Arabic}/u],
    ['فكلي الملف ده يا باشا', 'ar', /\p{Script=Arabic}/u],
    ['extrais les fichiers de cette archive, merci beaucoup', 'fr', /mot de passe/iu],
    ['extrae los archivos de este archivo comprimido, gracias', 'es', /contraseña/iu],
    ['extract the files from this zip', 'en', /password-protected/u],
  ])('asks for the password in the language of %s', async (message, _locale, words) => {
    const ask = archives({ action: 'EXTRACT' }, result(ArchiveResultCode.PASSWORD_REQUIRED));

    const answer = await ask([row(message, MessageRole.USER, ['arc'])]);

    expect(answer?.reply?.response.content).toMatch(words);
    expect(answer?.reply?.response.content).toContain('Q3.7z');
  });

  it('answers a bare password in the language of the chat and never shows it', async () => {
    const ask = archives({ action: 'EXTRACT' }, result(ArchiveResultCode.WRONG_PASSWORD));

    const answer = await ask([
      row('فك ضغط الملف', MessageRole.USER, ['arc']),
      asked,
      row(PASSWORD),
    ]);

    const reply = answer?.reply;
    expect(reply?.response.content).toMatch(/\p{Script=Arabic}/u);
    expect(JSON.stringify(reply)).not.toContain(PASSWORD);
  });

  it('a password written inside an Arabic sentence is never in the reply', async () => {
    const ask = archives({ action: 'EXTRACT' }, result(ArchiveResultCode.WRONG_PASSWORD));

    const answer = await ask([
      row(`فك ضغط الملف، كلمة السر ${PASSWORD}`, MessageRole.USER, ['arc']),
    ]);

    expect(JSON.stringify(answer?.reply)).not.toContain(PASSWORD);
    expect(answer?.reply?.response.content).toMatch(/\p{Script=Arabic}/u);
  });

  it.each([
    ['FILES_NOT_ALLOWED', 'extract the files from this zip', /not allowed to use files/u],
    ['FILES_NOT_ALLOWED', 'فك ضغط الملف', /غير مسموح/u],
    ['PERMISSIONS_UNREAD', 'extract the files from this zip', /try again in a moment/iu],
    ['PERMISSIONS_UNREAD', 'فك ضغط الملف', /تعذّر التحقق/u],
  ])('%s is said plainly for "%s"', async (reasonCode, message, words) => {
    const ask = archives({ action: 'EXTRACT' }, result(ArchiveResultCode.FAILED, { reasonCode }));

    const answer = await ask([row(message, MessageRole.USER, ['arc'])]);

    expect(answer?.reply?.response.content).toMatch(words);
    expect(answer?.reply?.response.content).not.toMatch(
      /failed|FILES_NOT_ALLOWED|PERMISSIONS_UNREAD/iu,
    );
    expect(answer?.reply?.metadata).toMatchObject({ archiveResult: { reasonCode } });
  });
});
