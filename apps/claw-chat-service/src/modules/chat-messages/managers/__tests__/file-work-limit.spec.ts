import { ArchiveResultCode, LinkFileResultCode } from '@claw/shared-types';
import { describe, expect, it, vi } from 'vitest';

import { type ChatMessage, MessageRole } from '../../../../generated/prisma';
import type { ConfirmationLocale } from '../../types/save-to-context.types';
import { fileLimitResponse } from '../../utilities/file-format.utility';
import { ArchiveTurnManager } from '../archive-turn.manager';
import { LinkFileTurnManager } from '../link-file-turn.manager';

/**
 * The daily limit of file work WITHOUT an AI (convert, pack, unpack) is not the limit of AI-written
 * files. A user who ran out of conversions was told "today's AI-written files" and shown an "AI file
 * limit" card: the wrong number named, on a plan page that says something else.
 */
const DAY = { used: 3, limit: 3, window: 'DAY', reason: null };
const LOCALES: ConfirmationLocale[] = [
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
];

const row = (content: string, fileIds: string[] = []): ChatMessage =>
  ({
    id: 'row-1',
    role: MessageRole.USER,
    content,
    metadata: { fileIds },
  }) as unknown as ChatMessage;

describe('the reply when the plan allowance of file work is used', () => {
  it('names AI-written files for a file a model wrote', () => {
    const reply = fileLimitResponse(DAY, 0, false);

    expect(reply.content).toMatch(/AI-written/u);
    expect(reply.fileLimit).toEqual({ used: 3, limit: 3, window: 'DAY' });
  });

  it('names file tasks, not AI-written files, for work done without a model', () => {
    const reply = fileLimitResponse(DAY, 0, false, 'FILE_TRANSFORM');

    expect(reply.content).not.toMatch(/AI|written/u);
    expect(reply.content).toMatch(/file tasks/u);
    expect(reply.content).toContain('3 of 3');
    expect(reply.fileLimit).toEqual({
      used: 3,
      limit: 3,
      window: 'DAY',
      feature: 'FILE_TRANSFORM',
    });
  });

  it.each(LOCALES)('says it in %s with its numbers and no placeholder left', (locale) => {
    const reply = fileLimitResponse(
      { used: 7, limit: 9, window: 'DAY' },
      0,
      false,
      'FILE_TRANSFORM',
      locale,
    );

    expect(reply.content).toMatch(/7/u);
    expect(reply.content).toMatch(/9/u);
    expect(reply.content).not.toMatch(/[{}]/u);
  });

  it('says it in Arabic in Arabic letters', () => {
    const reply = fileLimitResponse(DAY, 0, false, 'FILE_TRANSFORM', 'ar');

    expect(reply.content).toMatch(/\p{Script=Arabic}/u);
  });

  it('keeps one text for too many failed files, whichever allowance it was', () => {
    const hourly = { used: 30, limit: 30, window: 'HOUR' };

    const transform = fileLimitResponse(hourly, 0, false, 'FILE_TRANSFORM');

    expect(transform.content).toBe(fileLimitResponse(hourly, 0, false).content);
    expect(transform.content).toMatch(/last hour/u);
  });
});

describe('the limit of file work without a model, through the turn managers', () => {
  const opened = {
    sourceFilename: 'a.7z',
    fileCount: 2,
    skippedCount: 0,
    skipped: [],
    sourceLocked: false,
  };

  function archives(answer: object) {
    const run = vi.fn(async (..._call: unknown[]) => answer);
    const state = async () => ({
      isArchive: true,
      filename: 'a.7z',
      ingestionStatus: 'COMPLETED',
      locked: false,
    });
    const askPlanner = async (_prompt: string, _tokens: number, parse: (raw: string) => unknown) =>
      parse(JSON.stringify({ action: 'EXTRACT' }));
    const manager = new ArchiveTurnManager({ state, run } as never, { askPlanner } as never);
    return (content: string) =>
      manager.handle({ userId: 'u1', threadId: 't1', messages: [row(content, ['arc'])] });
  }

  it('an archive: file tasks in the chat text and the card marked as file work', async () => {
    const ask = archives({ ...opened, code: ArchiveResultCode.FAILED, planLimit: DAY });

    const answer = await ask('extract the files from this zip');

    expect(answer?.reply?.response.content).not.toMatch(/AI-written/u);
    expect(answer?.reply?.response.content).toMatch(/file tasks/u);
    expect(answer?.reply?.response.fileLimit).toMatchObject({ feature: 'FILE_TRANSFORM' });
  });

  it('an archive asked in Arabic is answered in Arabic', async () => {
    const ask = archives({ ...opened, code: ArchiveResultCode.FAILED, planLimit: DAY });

    const answer = await ask('فك ضغط الملف');

    expect(answer?.reply?.response.content).toMatch(/\p{Script=Arabic}/u);
    expect(answer?.reply?.response.content).not.toMatch(/AI/u);
  });

  it('a link: file tasks in the chat text and the card marked as file work', async () => {
    const deliver = vi.fn(async (..._call: unknown[]) => ({
      code: LinkFileResultCode.BUSY,
      sourceName: 'cat.png',
      planLimit: DAY,
    }));
    const planned = { action: 'DELIVER', source: 'LINK', format: 'webp', language: 'en' };
    const askPlanner = async (_prompt: string, _tokens: number, parse: (raw: string) => unknown) =>
      parse(JSON.stringify(planned));
    const manager = new LinkFileTurnManager(
      { deliver } as never,
      {} as never,
      { askPlanner } as never,
      {} as never,
      {} as never,
    );

    const reply = await manager.handle({
      userId: 'u1',
      threadId: 't1',
      messages: [row('https://example.com/cat.png as webp')],
      isGenerationTurn: true,
    });

    expect(reply?.response.content).not.toMatch(/AI-written/u);
    expect(reply?.response.fileLimit).toMatchObject({ feature: 'FILE_TRANSFORM' });
  });
});
