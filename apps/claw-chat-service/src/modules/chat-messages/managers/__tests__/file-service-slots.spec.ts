import { ArchiveOutputFormat, ArchiveResultCode, LinkFileResultCode } from '@claw/shared-types';
import { describe, expect, it, vi } from 'vitest';

import { type ChatMessage, MessageRole } from '../../../../generated/prisma';
import { ArchiveTurnManager } from '../archive-turn.manager';
import { LinkFileTurnManager } from '../link-file-turn.manager';

/**
 * file-service counts the files it makes from a link or an archive, once per slot. Chat names the slot
 * of the turn, so a repeated delivery hands over the same file and never counts it twice.
 */
const LINK = 'https://example.com/cat.png';
const SLOT = { userMessageId: 'row-1', operationIndex: 0, regenerateCounter: 0 };
const DAY = { used: 3, limit: 3, window: 'DAY', reason: null };
const HOUR = { used: 30, limit: 30, window: 'HOUR', reason: null };

const row = (content: string, fileIds: string[] = []): ChatMessage =>
  ({
    id: 'row-1',
    role: MessageRole.USER,
    content,
    metadata: { fileIds },
  }) as unknown as ChatMessage;

function links(answer: object) {
  const deliver = vi.fn(async (..._call: unknown[]) => answer);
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
  const ask = () =>
    manager.handle({
      userId: 'u1',
      threadId: 't1',
      messages: [row(`${LINK} as webp`)],
      isGenerationTurn: true,
    });
  return { manager, deliver, ask };
}

describe('a file made from a link', () => {
  const made = {
    code: LinkFileResultCode.DELIVERED,
    sourceName: 'cat.png',
    output: { fileId: 'out-1', filename: 'cat.webp', mimeType: 'image/webp', sizeBytes: 9 },
  };

  it('is counted under the slot of the turn', async () => {
    const { ask, deliver } = links(made);

    await ask();

    expect(deliver.mock.calls.at(0)?.at(0)).toMatchObject({ url: LINK, reservation: SLOT });
  });

  it('is not counted when it is only read for a later step', async () => {
    const { manager, deliver } = links(made);

    await manager.fetch('u1', 'original' as never, { url: LINK }, null);

    expect(deliver.mock.calls.at(0)?.at(0)).toMatchObject({ reservation: null });
  });

  it.each([
    [DAY, /tomorrow/u],
    [HOUR, /last hour/u],
  ])('says the limit that refused it: %o', async (planLimit, words) => {
    const refused = { code: LinkFileResultCode.BUSY, sourceName: 'cat.png', planLimit };

    const reply = await links(refused).ask();

    expect(reply?.response.content).toMatch(words);
    expect(reply?.response.fileLimit).toMatchObject({ window: planLimit.window });
    expect(reply?.metadata).not.toHaveProperty('deliveredFileIds');
  });
});

describe('a file made from an archive', () => {
  const opened = {
    sourceFilename: 'a.7z',
    fileCount: 2,
    skippedCount: 0,
    skipped: [],
    sourceLocked: false,
  };

  function archives(plan: object, answer: object) {
    const run = vi.fn(async (..._call: unknown[]) => answer);
    const state = async () => ({
      isArchive: true,
      filename: 'a.7z',
      ingestionStatus: 'COMPLETED',
      locked: true,
    });
    const askPlanner = async (_prompt: string, _tokens: number, parse: (raw: string) => unknown) =>
      parse(JSON.stringify(plan));
    const manager = new ArchiveTurnManager({ state, run } as never, { askPlanner } as never);
    const ask = (content: string) =>
      manager.handle({ userId: 'u1', threadId: 't1', messages: [row(content, ['arc'])] });
    return { run, ask };
  }

  it.each([
    ['unzip it, the password is Made#up77', { action: 'EXTRACT' }],
    [
      'make it a zip, the password is Made#up77',
      { action: 'REPACKAGE', format: ArchiveOutputFormat.ZIP },
    ],
  ])('is counted under the slot of the turn: %s', async (content, plan) => {
    const output = { fileId: 'out-1', filename: 'a.zip', sizeBytes: 9, encrypted: false };
    const { run, ask } = archives(plan, { ...opened, code: ArchiveResultCode.DELIVERED, output });

    await ask(content);

    expect(run.mock.calls.at(0)?.at(0)).toMatchObject({ reservation: SLOT });
  });

  it('opening one to read it is not counted', async () => {
    const { run, ask } = archives(
      { action: 'READ' },
      { ...opened, code: ArchiveResultCode.UNLOCKED },
    );

    await ask('what is in it? the password is Made#up77');

    expect(run).toHaveBeenCalledOnce();
    expect(run.mock.calls.at(0)?.at(0)).not.toHaveProperty('reservation');
  });

  it('says the plan limit that refused it, never that packing failed', async () => {
    const refused = { ...opened, code: ArchiveResultCode.FAILED, planLimit: DAY };
    const { ask } = archives({ action: 'EXTRACT' }, refused);

    const answer = await ask('unzip it, the password is Made#up77');

    expect(answer?.reply?.response.content).toMatch(/tomorrow/u);
    expect(answer?.reply?.response.fileLimit).toMatchObject({ used: 3, limit: 3 });
  });
});
