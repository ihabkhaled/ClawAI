import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hashReader } from '../../../publications/utilities/publication-viewer.utility';
import { AccountDeletionRepository } from '../account-deletion.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const SECRET = 's'.repeat(40);
const USER = 'account-private-1';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ INTER_SERVICE_AUTH_TOKEN: 's'.repeat(40) }) },
}));

type Mock = ReturnType<typeof vi.fn>;
type Model = { findMany: Mock; deleteMany: Mock; updateMany: Mock };

/** Each `findMany` answers from its queue (then empty), so a step ends when its queue does. */
function model(queue: unknown[][] = []): Model {
  const answers = [...queue];
  return {
    findMany: vi.fn(async () => answers.shift() ?? []),
    deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
  };
}

function build() {
  const prisma = {
    threadDeletedAccount: { createMany: vi.fn().mockResolvedValue({ count: 1 }) },
    threadFormatPass: model(),
    threadPublication: model(),
    threadPublicationReader: model(),
    threadPublicationView: model(),
    threadPublicationReaction: model(),
    threadPublicationComment: model(),
    threadPublicationCommentReaction: model(),
    threadPublicationCommentMention: model(),
    threadPublicationChangeRequest: model(),
    threadPublicationReport: model(),
    tunableSetting: model(),
    tunableSettingHistory: model(),
    $executeRaw: vi.fn().mockResolvedValue(1),
    $transaction: vi.fn(),
  };
  prisma.$transaction.mockImplementation(async (work: (client: unknown) => unknown) =>
    work(prisma),
  );
  return prisma;
}

/** A raw statement reaches the handler as its text pieces followed by its values. */
const sqlOf = (call: unknown[]): string => (call[0] as string[]).join('?');

describe('Threads AccountDeletionRepository', () => {
  let prisma: ReturnType<typeof build>;
  let repository: AccountDeletionRepository;

  beforeEach(() => {
    prisma = build();
    repository = new AccountDeletionRepository(prismaDouble(prisma));
  });

  it('records a digest-only tombstone first and reports a clean first pass', async () => {
    await expect(repository.applyDeletion(USER, 'event-1', new Date())).resolves.toEqual({
      firstTime: true,
      complete: true,
    });
    const tombstone = prisma.threadDeletedAccount.createMany.mock.calls[0]?.[0];
    expect(tombstone?.data[0].accountHash).toMatch(/^[a-f0-9]{64}$/);
    expect(tombstone?.data[0].accountHash).not.toBe(USER);
    expect(prisma.threadDeletedAccount.createMany.mock.invocationCallOrder[0]).toBeLessThan(
      prisma.threadPublication.findMany.mock.invocationCallOrder[0]!,
    );
  });

  it('deletes every own Thread, public ones too, in batches, after its Board words', async () => {
    prisma.threadPublication.findMany
      .mockResolvedValueOnce([{ id: 'p1' }, { id: 'p2' }])
      .mockResolvedValueOnce([{ id: 'p3' }])
      .mockResolvedValue([]);
    await repository.applyDeletion(USER, 'event-1', new Date());

    expect(prisma.threadPublication.findMany).toHaveBeenCalledWith({
      where: { ownerId: USER },
      select: { id: true },
      take: 25,
    });
    expect(prisma.threadPublication.deleteMany).toHaveBeenNthCalledWith(1, {
      where: { ownerId: USER, id: { in: ['p1', 'p2'] } },
    });
    expect(prisma.threadPublication.deleteMany).toHaveBeenNthCalledWith(2, {
      where: { ownerId: USER, id: { in: ['p3'] } },
    });
    expect(prisma.threadFormatPass.deleteMany).toHaveBeenCalledWith({ where: { ownerId: USER } });
    const wordSql = prisma.$executeRaw.mock.calls
      .map(sqlOf)
      .find((sql) => sql.includes('thread_board_words'));
    expect(wordSql).toBeDefined();
    expect(prisma.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(
      prisma.threadPublication.deleteMany.mock.invocationCallOrder[0]!,
    );
    // No Thread is kept as an anonymous public page any more.
    expect(prisma.threadPublication.updateMany).not.toHaveBeenCalled();
  });

  it('removes the reader hash and views, and lowers the reader count of what it read', async () => {
    const readerHash = hashReader(SECRET, USER);
    prisma.threadPublicationReader.findMany.mockResolvedValueOnce([{ publicationId: 'pub-read' }]);
    prisma.threadPublicationView.findMany.mockResolvedValueOnce([{ id: 'v1' }]);
    await repository.applyDeletion(USER, 'event-1', new Date());

    expect(prisma.threadPublicationReader.deleteMany).toHaveBeenCalledWith({
      where: { readerHash, publicationId: { in: ['pub-read'] } },
    });
    expect(prisma.threadPublication.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['pub-read'] } },
      data: { readerCount: { decrement: 1 } },
    });
    expect(prisma.threadPublicationView.deleteMany).toHaveBeenCalledWith({
      where: { viewerHash: readerHash, id: { in: ['v1'] } },
    });
  });

  it('touches no reader counts for an account that read nothing', async () => {
    await repository.applyDeletion(USER, 'event-1', new Date());
    expect(prisma.threadPublicationReader.deleteMany).not.toHaveBeenCalled();
    expect(prisma.threadPublication.updateMany).not.toHaveBeenCalled();
  });

  it('removes the reactions on other Threads and recomputes their Board counts', async () => {
    prisma.threadPublicationReaction.findMany.mockResolvedValueOnce([
      { id: 'r1', publicationId: 'other-1' },
      { id: 'r2', publicationId: 'other-1' },
      { id: 'r3', publicationId: 'other-2' },
    ]);
    await repository.applyDeletion(USER, 'event-1', new Date());

    expect(prisma.threadPublicationReaction.deleteMany).toHaveBeenCalledWith({
      where: { userId: USER, id: { in: ['r1', 'r2', 'r3'] } },
    });
    const recompute = prisma.$executeRaw.mock.calls
      .map(sqlOf)
      .find((sql) => sql.includes('like_count'));
    expect(recompute).toContain('comment_count');
    const call = prisma.$executeRaw.mock.calls.find((c) => sqlOf(c).includes('like_count'));
    expect(call?.slice(1)).toEqual([expect.objectContaining({ value: ['other-1', 'other-2'] })]);
  });

  it('deletes comments nobody answered and recomputes the count of that Thread', async () => {
    prisma.threadPublicationComment.findMany
      .mockResolvedValueOnce([{ id: 'c1', publicationId: 'other-1' }])
      .mockResolvedValueOnce([])
      .mockResolvedValue([]);
    await repository.applyDeletion(USER, 'event-1', new Date());

    expect(prisma.threadPublicationComment.findMany).toHaveBeenCalledWith({
      where: { authorId: USER, children: { none: {} }, replies: { none: {} } },
      select: { id: true, publicationId: true },
      take: 200,
    });
    expect(prisma.threadPublicationComment.deleteMany).toHaveBeenCalledWith({
      where: { authorId: USER, id: { in: ['c1'] } },
    });
  });

  it('keeps a comment others answered as an empty placeholder, so their replies keep their place', async () => {
    // First loop: no leaf. Second loop: one answered comment.
    prisma.threadPublicationComment.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'c-answered', publicationId: 'other-1' }])
      .mockResolvedValue([]);
    await repository.applyDeletion(USER, 'event-1', new Date());

    expect(prisma.threadPublicationComment.deleteMany).not.toHaveBeenCalled();
    expect(prisma.threadPublicationCommentReaction.deleteMany).toHaveBeenCalledWith({
      where: { commentId: { in: ['c-answered'] } },
    });
    expect(prisma.threadPublicationCommentMention.deleteMany).toHaveBeenCalledWith({
      where: { commentId: { in: ['c-answered'] } },
    });
    expect(prisma.threadPublicationComment.updateMany).toHaveBeenCalledWith({
      where: { authorId: USER, id: { in: ['c-answered'] } },
      data: { authorId: null, replyToUserId: null, status: 'DELETED', content: '' },
    });
  });

  it('forgets the account votes, mentions and reply targets, scoped to it', async () => {
    prisma.threadPublicationCommentReaction.findMany.mockResolvedValueOnce([{ id: 'cr1' }]);
    prisma.threadPublicationCommentMention.findMany.mockResolvedValueOnce([{ commentId: 'cm1' }]);
    prisma.threadPublicationComment.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'reply-1' }]);
    await repository.applyDeletion(USER, 'event-1', new Date());

    expect(prisma.threadPublicationCommentReaction.deleteMany).toHaveBeenCalledWith({
      where: { userId: USER, id: { in: ['cr1'] } },
    });
    expect(prisma.threadPublicationCommentMention.deleteMany).toHaveBeenCalledWith({
      where: { userId: USER, commentId: { in: ['cm1'] } },
    });
    expect(prisma.threadPublicationComment.updateMany).toHaveBeenCalledWith({
      where: { replyToUserId: USER, id: { in: ['reply-1'] } },
      data: { replyToUserId: null },
    });
  });

  it('deletes the suggestions the account made, decided or not', async () => {
    prisma.threadPublicationChangeRequest.findMany.mockResolvedValueOnce([{ id: 'cr' }]);
    await repository.applyDeletion(USER, 'event-1', new Date());
    expect(prisma.threadPublicationChangeRequest.findMany).toHaveBeenCalledWith({
      where: { requesterId: USER },
      select: { id: true },
      take: 200,
    });
    expect(prisma.threadPublicationChangeRequest.deleteMany).toHaveBeenCalledWith({
      where: { requesterId: USER, id: { in: ['cr'] } },
    });
  });

  it('keeps reports filed by the account for moderation without who or what, and drops it as moderator', async () => {
    await repository.applyDeletion(USER, 'event-1', new Date());
    expect(prisma.threadPublicationReport.updateMany).toHaveBeenCalledWith({
      where: { reporterId: USER },
      data: { reporterId: null, details: null },
    });
    expect(prisma.threadPublicationReport.updateMany).toHaveBeenCalledWith({
      where: { moderatedBy: USER },
      data: { moderatedBy: null },
    });
    expect(prisma.threadPublicationReport.deleteMany).not.toHaveBeenCalled();
  });

  it('keeps the settings history but forgets which admin account made each change (no foreign key to cascade)', async () => {
    await repository.applyDeletion(USER, 'event-1', new Date());
    expect(prisma.tunableSettingHistory.updateMany).toHaveBeenCalledWith({
      where: { actorUserId: USER },
      data: { actorUserId: null },
    });
    expect(prisma.tunableSetting.updateMany).toHaveBeenCalledWith({
      where: { updatedByUserId: USER },
      data: { updatedByUserId: null },
    });
    expect(prisma.tunableSettingHistory.deleteMany).not.toHaveBeenCalled();
  });

  it('only ever scopes by the deleted account (id or its reader hash)', async () => {
    prisma.threadPublication.findMany.mockResolvedValueOnce([{ id: 'p1' }]);
    prisma.threadPublicationReaction.findMany.mockResolvedValueOnce([
      { id: 'r', publicationId: 'x' },
    ]);
    prisma.threadPublicationComment.findMany.mockResolvedValueOnce([
      { id: 'c', publicationId: 'x' },
    ]);
    await repository.applyDeletion(USER, 'event-1', new Date());
    const readerHash = hashReader(SECRET, USER);
    const scoped = (where: Record<string, unknown>): boolean =>
      [
        where['ownerId'],
        where['userId'],
        where['authorId'],
        where['requesterId'],
        where['reporterId'],
        where['moderatedBy'],
        where['actorUserId'],
        where['updatedByUserId'],
        where['replyToUserId'],
        where['readerHash'],
        where['viewerHash'],
      ].some((value) => value === USER || value === readerHash);
    for (const [name, value] of Object.entries(prisma)) {
      if (typeof value !== 'object' || !('deleteMany' in value)) continue;
      for (const method of ['deleteMany', 'updateMany', 'findMany'] as const) {
        for (const call of (value as Model)[method].mock.calls) {
          const where = (call[0] as { where?: Record<string, unknown> }).where;
          // The ones by comment id are children of rows already selected by account.
          if (
            where &&
            !('commentId' in where) &&
            !('id' in where && Object.keys(where).length === 1)
          ) {
            expect(scoped(where), `${name}.${method}`).toBe(true);
          }
        }
      }
    }
  });

  it('is a cheap no-op on a repeated event (round 1 or 2): nothing is selected, nothing deleted', async () => {
    prisma.threadDeletedAccount.createMany.mockResolvedValue({ count: 0 });
    await expect(repository.applyDeletion(USER, 'event-1', new Date())).resolves.toEqual({
      firstTime: false,
      complete: true,
    });
    expect(prisma.threadPublication.deleteMany).not.toHaveBeenCalled();
    expect(prisma.threadPublicationComment.deleteMany).not.toHaveBeenCalled();
    expect(prisma.threadPublicationReaction.deleteMany).not.toHaveBeenCalled();
  });

  it('erases what a repeated event finds left (a Thread started by a request still in flight)', async () => {
    prisma.threadDeletedAccount.createMany.mockResolvedValue({ count: 0 });
    prisma.threadPublication.findMany.mockResolvedValueOnce([{ id: 'late' }]);
    await repository.applyDeletion(USER, 'event-1', new Date());
    expect(prisma.threadPublication.deleteMany).toHaveBeenCalledWith({
      where: { ownerId: USER, id: { in: ['late'] } },
    });
  });

  it('reports incomplete, so the event fails and is delivered again, when a step hits its batch cap', async () => {
    prisma.threadPublicationReaction.findMany.mockResolvedValue([{ id: 'r', publicationId: 'x' }]);
    const outcome = await repository.applyDeletion(USER, 'event-1', new Date());
    expect(outcome.complete).toBe(false);
    expect(prisma.threadPublicationReaction.findMany).toHaveBeenCalledTimes(500);
  });

  it('lets a database failure propagate', async () => {
    prisma.threadPublicationReaction.deleteMany.mockRejectedValue(new Error('db down'));
    prisma.threadPublicationReaction.findMany.mockResolvedValueOnce([
      { id: 'r', publicationId: 'x' },
    ]);
    await expect(repository.applyDeletion(USER, 'event-1', new Date())).rejects.toThrow('db down');
  });
});
