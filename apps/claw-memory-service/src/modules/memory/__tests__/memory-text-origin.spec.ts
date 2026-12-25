import { type Mock, vi } from 'vitest';

import { MemorySource, MemoryTextOrigin, MemoryType } from '../../../generated/prisma';
import { createMemorySchema } from '../dto/create-memory.dto';
import { saveMemoryFromChatSchema } from '../dto/save-memory-from-chat.dto';
import { MemorySensitivityManager } from '../managers/memory-sensitivity.manager';
import { MemoryService } from '../services/memory.service';
import { textOriginOf } from '../utilities/text-origin.utility';

const chatSave = {
  userId: 'u1',
  type: MemoryType.FACT,
  content: 'The office opens at nine.',
  sourceThreadId: 't1',
  sourceMessageId: 'msg-1',
};
const typed = { type: MemoryType.FACT, content: 'I work in Cairo.' };

function setup(): { service: MemoryService; repo: Record<string, Mock>; suggest: Mock } {
  const repo = {
    findBySourceMessage: vi.fn().mockResolvedValue(null),
    existsSimilar: vi.fn().mockResolvedValue(false),
    createWithinLimit: vi.fn(async (data: object) => ({ id: 'm1', ...data })),
  };
  const suggest = vi.fn(async (data: object) => ({ id: 's1', ...data }));
  const classifier = new MemorySensitivityManager();
  vi.spyOn(classifier, 'classifyWithOllama').mockResolvedValue(classifier.classify('plain'));
  const service = new MemoryService(
    repo as never,
    { extract: vi.fn().mockResolvedValue([{ ...typed, confidence: 0.99 }]) } as never,
    classifier,
    { embedOne: vi.fn() } as never,
    { create: suggest, decide: vi.fn() } as never,
    { record: vi.fn() } as never,
    { get: vi.fn().mockResolvedValue({ pausedAll: false, autoApproveThreshold: 0.8 }) } as never,
    { publish: vi.fn(), subscribe: vi.fn() } as never,
    {
      resolve: vi.fn().mockResolvedValue({ isAdmin: true }),
      isTrialOver: vi.fn().mockResolvedValue(false),
    } as never,
  );
  return { service, repo, suggest };
}

const stored = (repo: Record<string, Mock>): unknown =>
  (repo['createWithinLimit']?.mock.calls[0]?.[0] as { textOrigin?: unknown }).textOrigin;

describe('where the text of a memory came from', () => {
  it.each([
    [true, MemoryTextOrigin.OUTSIDE],
    [false, MemoryTextOrigin.OWN],
    [undefined, null],
    ['yes', null],
  ])('reads a flag of %s as %s', (flag, origin) => {
    expect(textOriginOf(flag)).toBe(origin);
  });

  it.each([
    [{ outsideText: true }, MemoryTextOrigin.OUTSIDE],
    [{ outsideText: false }, MemoryTextOrigin.OWN],
    [{}, null],
  ])('is stored for a save from a chat sent with %o', async (flag, origin) => {
    const { service, repo } = setup();
    await service.saveFromChat(saveMemoryFromChatSchema.parse({ ...chatSave, ...flag }));
    expect(stored(repo)).toBe(origin);
  });

  it.each([
    ['typed by the user', typed, MemoryTextOrigin.OWN],
    ['tied to a chat message', { ...typed, sourceMessageId: 'msg-1' }, null],
    ['tied to a chat', { ...typed, sourceThreadId: 't1' }, null],
    ['labelled as imported', { ...typed, source: MemorySource.IMPORTED }, null],
  ])('is set for a memory %s', async (_label, dto, origin) => {
    const { service, repo } = setup();
    await service.createFromUser('u1', createMemorySchema.parse(dto));
    expect(stored(repo)).toBe(origin);
  });

  it('cannot be chosen by the client', () => {
    expect(createMemorySchema.parse({ ...typed, textOrigin: 'OWN' })).not.toHaveProperty(
      'textOrigin',
    );
  });

  it('is unknown for any other write, such as an import', async () => {
    const { service, repo } = setup();
    await service.createMemory('u1', createMemorySchema.parse(typed));
    expect(stored(repo)).toBeNull();
  });

  it('is kept on a memory whose text had to be masked', async () => {
    const { service, repo } = setup();
    await service.saveFromChat(
      saveMemoryFromChatSchema.parse({
        ...chatSave,
        content: ['pass', 'word: ', 'x'.repeat(12)].join(''),
        outsideText: true,
      }),
    );
    expect(stored(repo)).toBe(MemoryTextOrigin.OUTSIDE);
  });

  it.each([
    [{ outsideText: true }, MemoryTextOrigin.OUTSIDE],
    [{ outsideText: false }, MemoryTextOrigin.OWN],
    [{}, null],
  ])('follows an extracted memory from an event with %o', async (flag, origin) => {
    const { service, repo, suggest } = setup();
    await (
      service as unknown as { handleMessageCompleted: (data: unknown) => Promise<void> }
    ).handleMessageCompleted({
      messageId: 'msg-1',
      threadId: 't1',
      userId: 'u1',
      userContent: 'Where am I?',
      content: 'In Cairo.',
      ...flag,
    });
    expect(suggest).toHaveBeenCalledWith(expect.objectContaining({ textOrigin: origin }));
    expect(stored(repo)).toBe(origin);
  });
});
