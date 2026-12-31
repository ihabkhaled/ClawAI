import { vi } from 'vitest';

import { MessageRole, ThreadOrigin } from '../../../generated/prisma';
import { type PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { ChatMessagesRepository } from '../../chat-messages/repositories/chat-messages.repository';
import { type ThreadShareRevocationService } from '../../chat-shares/services/thread-share-revocation.service';
import { type DailyLimitService } from '../../chat-messages/services/daily-limit.service';
import { ChatThreadsRepository } from '../repositories/chat-threads.repository';
import { ChatThreadsService } from '../services/chat-threads.service';
import { createDailyUsagePrismaFake } from './support/daily-usage-prisma.fake';

/**
 * The daily chat and message limits count what the user did today, not what is
 * still stored. Both used to be a COUNT over live rows, so deleting a thread
 * gave the allowance back and a user at the limit could carry on.
 */
describe('daily chat and message usage survives deletes', () => {
  const USER = 'user-1';
  const LIMIT = 2;
  let prisma: ReturnType<typeof createDailyUsagePrismaFake>;
  let threads: ChatThreadsRepository;
  let messages: ChatMessagesRepository;
  let service: ChatThreadsService;

  const newThread = (origin: ThreadOrigin = ThreadOrigin.WEB) =>
    threads.createWithinDailyLimit({ userId: USER, title: 't', origin }, LIMIT);

  const send = (threadId: string) =>
    messages.createUserMessageWithinDailyLimit(
      USER,
      { threadId, role: MessageRole.USER, content: 'hi' },
      LIMIT,
    );

  const unlimitedThread = async (): Promise<string> => {
    const thread = await threads.createWithinDailyLimit({ userId: USER, title: 't' }, null);
    return thread?.id ?? '';
  };

  beforeEach(() => {
    prisma = createDailyUsagePrismaFake();
    threads = new ChatThreadsRepository(prisma as unknown as PrismaService);
    messages = new ChatMessagesRepository(prisma as unknown as PrismaService);
    service = new ChatThreadsService(
      threads,
      messages,
      { publish: vi.fn().mockResolvedValue(void 0) } as never,
      { resolve: vi.fn() } as unknown as DailyLimitService,
      { revokeForDeletedThread: vi.fn() } as unknown as ThreadShareRevocationService,
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([ThreadOrigin.WEB, ThreadOrigin.CODING_AGENT])(
    'refuses a new %s chat at the limit after a chat was deleted',
    async (origin) => {
      const first = await newThread(origin);
      await newThread(origin);

      await service.deleteThread(first?.id ?? '', USER);

      await expect(newThread(origin)).resolves.toBeNull();
      await expect(threads.countCreatedToday(USER)).resolves.toBe(LIMIT);
    },
  );

  it('keeps refusing after every chat was deleted one by one', async () => {
    const created = [await newThread(), await newThread()];
    for (const thread of created) await service.deleteThread(thread?.id ?? '', USER);

    await expect(newThread()).resolves.toBeNull();
  });

  it('refuses a message at the limit after its thread was deleted', async () => {
    const first = await unlimitedThread();
    await send(first);
    await send(first);

    await service.deleteThread(first, USER);

    await expect(send(await unlimitedThread())).resolves.toBeNull();
    await expect(messages.countUserMessagesToday(USER)).resolves.toBe(LIMIT);
  });

  it.each([
    ['rewind', async (id: string, pivot: string) => messages.deleteAfterMessage(id, pivot)],
    ['edit and rerun', async (id: string) => messages.deleteCreatedAfter(id, new Date(0))],
    ['clear thread', async (id: string) => messages.deleteByThreadId(id)],
  ])('does not give a message back on %s', async (_name, remove) => {
    const threadId = await unlimitedThread();
    const pivot = await send(threadId);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await send(threadId);

    await remove(threadId, pivot?.id ?? '');

    await expect(send(threadId)).resolves.toBeNull();
  });

  it('counts a lab run (plain create) the same way, and only the user turns', async () => {
    const lab = await threads.create({ userId: USER, title: 'Compare' });
    await messages.create({ threadId: lab.id, role: MessageRole.USER, content: 'q' });
    await messages.create({ threadId: lab.id, role: MessageRole.ASSISTANT, content: 'a' });

    await service.deleteThread(lab.id, USER);

    await expect(threads.countCreatedToday(USER)).resolves.toBe(1);
    await expect(messages.countUserMessagesToday(USER)).resolves.toBe(1);
  });

  it('counts usage that had no counter yet, from the rows already stored today', async () => {
    prisma.rows.threads.push({ id: 'old-1', userId: USER, createdAt: new Date() });
    prisma.rows.threads.push({ id: 'old-2', userId: USER, createdAt: new Date() });

    await expect(threads.countCreatedToday(USER)).resolves.toBe(LIMIT);
    await expect(newThread()).resolves.toBeNull();
  });

  it('lets exactly one of many concurrent sends through at the limit', async () => {
    const threadId = await unlimitedThread();
    await send(threadId);

    const results = await Promise.all(Array.from({ length: 8 }, () => send(threadId)));

    expect(results.filter((result) => result !== null)).toHaveLength(1);
    await expect(messages.countUserMessagesToday(USER)).resolves.toBe(LIMIT);
  });

  it('lets exactly one of many concurrent chats through at the limit', async () => {
    await newThread();

    const results = await Promise.all(Array.from({ length: 8 }, () => newThread()));

    expect(results.filter((result) => result !== null)).toHaveLength(1);
    await expect(threads.countCreatedToday(USER)).resolves.toBe(LIMIT);
  });

  it('counts a branch as a chat, and keeps it after the branch is deleted', async () => {
    const source = await newThread();

    const branch = await threads.createBranchWithinDailyLimit(
      { userId: USER, title: 'b' },
      LIMIT,
      source?.id ?? '',
      new Date(),
    );
    await service.deleteThread(branch?.id ?? '', USER);

    await expect(newThread()).resolves.toBeNull();
  });

  it('starts again on the next UTC day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-30T23:59:00.000Z'));
    await newThread();
    await newThread();
    await expect(newThread()).resolves.toBeNull();

    vi.setSystemTime(new Date('2026-12-01T00:01:00.000Z'));

    await expect(newThread()).resolves.not.toBeNull();
    await expect(threads.countCreatedToday(USER)).resolves.toBe(1);
  });
});
