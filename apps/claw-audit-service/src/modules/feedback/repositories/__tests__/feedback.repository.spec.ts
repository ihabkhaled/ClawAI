import { type Mock, vi } from 'vitest';
import { FEEDBACK_TICKET_NUMBER_PAD, FEEDBACK_TICKET_PREFIX } from '@claw/shared-constants';

import { FeedbackSource } from '../../../../common/enums';
import { FeedbackRepository } from '../feedback.repository';

// The repository is the only place a query is built, so the ownership filter
// and the ticket-number lookup are asserted on the query object itself rather
// than on whatever a service happened to return.

function models(): {
  ticketModel: Record<string, Mock>;
  counterModel: Record<string, Mock>;
  lastFilter: () => unknown;
} {
  const captured: unknown[] = [];
  const chain = {
    select: vi.fn().mockReturnThis(),
    sort: vi.fn().mockReturnThis(),
    skip: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    exec: vi.fn().mockResolvedValue([]),
  };
  const ticketModel = {
    find: vi.fn((filter: unknown) => {
      captured.push(filter);
      return chain;
    }),
    countDocuments: vi.fn(() => ({ exec: vi.fn().mockResolvedValue(0) })),
    findById: vi.fn(() => ({ exec: vi.fn().mockResolvedValue(null) })),
    findOne: vi.fn(() => ({ exec: vi.fn().mockResolvedValue(null) })),
    aggregate: vi.fn(() => ({ exec: vi.fn().mockResolvedValue([]) })),
    findByIdAndUpdate: vi.fn(() => ({ exec: vi.fn().mockResolvedValue(null) })),
  };
  const counterModel = {
    findOneAndUpdate: vi.fn(() => ({ exec: vi.fn().mockResolvedValue({ seq: 42 }) })),
  };
  return { ticketModel, counterModel, lastFilter: () => captured.at(-1) };
}

function repository(): { repo: FeedbackRepository; lastFilter: () => unknown } {
  const { ticketModel, counterModel, lastFilter } = models();
  const repo = new FeedbackRepository(ticketModel as never, counterModel as never);
  return { repo, lastFilter };
}

const base = { page: 1, limit: 20 };

describe('ticket numbers', () => {
  it('formats the counter value with the shared prefix and padding', async () => {
    const { repo } = repository();

    await expect(repo.nextTicketNumber()).resolves.toBe(
      `${FEEDBACK_TICKET_PREFIX}-${'42'.padStart(FEEDBACK_TICKET_NUMBER_PAD, '0')}`,
    );
  });

  it('allocates atomically with $inc and upsert, never a read-then-write', async () => {
    const { ticketModel, counterModel } = models();
    const repo = new FeedbackRepository(ticketModel as never, counterModel as never);

    await repo.nextTicketNumber();

    expect(counterModel.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: 'feedback' },
      { $inc: { seq: 1 } },
      expect.objectContaining({ upsert: true }),
    );
  });
});

describe('findPaginated builds a safe query', () => {
  it('puts userId in the filter so a list cannot leak another tenant', async () => {
    const { repo, lastFilter } = repository();

    await repo.findPaginated({ ...base, userId: 'user-a' });

    expect(lastFilter()).toMatchObject({ userId: 'user-a' });
  });

  it('omits userId entirely for the admin list', async () => {
    const { repo, lastFilter } = repository();

    await repo.findPaginated({ ...base });

    expect(lastFilter()).not.toHaveProperty('userId');
  });

  it('looks a ticket number up exactly instead of through the text index', async () => {
    const { repo, lastFilter } = repository();

    await repo.findPaginated({ ...base, search: 'FDB-000003' });

    // Mongo tokenises the hyphen, so a $text search for FDB-000003 matched
    // every ticket. Exact match is the only correct reading of that input.
    expect(lastFilter()).toMatchObject({ ticketNumber: 'FDB-000003' });
    expect(lastFilter()).not.toHaveProperty('$text');
  });

  it('accepts a lowercase ticket number', async () => {
    const { repo, lastFilter } = repository();

    await repo.findPaginated({ ...base, search: 'fdb-000003' });

    expect(lastFilter()).toMatchObject({ ticketNumber: 'FDB-000003' });
  });

  it('falls back to full-text search for anything else', async () => {
    const { repo, lastFilter } = repository();

    await repo.findPaginated({ ...base, search: 'sidebar truncates' });

    expect(lastFilter()).toMatchObject({ $text: { $search: 'sidebar truncates' } });
  });

  it('combines owner, status and type filters', async () => {
    const { repo, lastFilter } = repository();

    await repo.findPaginated({ ...base, userId: 'user-a', status: 'OPEN', type: 'BUG_REPORT' });

    expect(lastFilter()).toMatchObject({
      userId: 'user-a',
      status: 'OPEN',
      type: 'BUG_REPORT',
    });
  });
});

describe('findByIdForUser', () => {
  it('scopes by owner inside the query', async () => {
    const { ticketModel, counterModel } = models();
    const repo = new FeedbackRepository(ticketModel as never, counterModel as never);

    await repo.findByIdForUser('ticket-1', 'user-a');

    expect(ticketModel.findOne).toHaveBeenCalledWith({ _id: 'ticket-1', userId: 'user-a' });
  });
});

describe('source filter and backfill', () => {
  it('puts source in the filter so admins can separate public from signed-in tickets', async () => {
    const { repo, lastFilter } = repository();

    await repo.findPaginated({ ...base, source: FeedbackSource.PUBLIC });

    expect(lastFilter()).toMatchObject({ source: 'PUBLIC' });
  });

  it('omits source when no filter is given', async () => {
    const { repo, lastFilter } = repository();

    await repo.findPaginated({ ...base });

    expect(lastFilter()).not.toHaveProperty('source');
  });

  it('backfills only documents with no source, as AUTHENTICATED, and reports the count', async () => {
    const { ticketModel, counterModel } = models();
    const updateMany = vi.fn(() => ({ exec: vi.fn().mockResolvedValue({ modifiedCount: 4 }) }));
    const repo = new FeedbackRepository(
      { ...ticketModel, updateMany } as never,
      counterModel as never,
    );

    await expect(repo.backfillSource()).resolves.toBe(4);

    expect(updateMany).toHaveBeenNthCalledWith(
      1,
      { source: { $exists: false } },
      { $set: { source: 'AUTHENTICATED' } },
    );
    expect(updateMany).toHaveBeenNthCalledWith(
      2,
      { reporterName: { $exists: false } },
      { $set: { reporterName: null } },
    );
  });
});

describe('the admin list', () => {
  it('leaves archived tickets out of "All"', async () => {
    const { repo, lastFilter } = repository();

    await repo.findPaginated({ ...base, isAdminList: true });

    expect(lastFilter()).toMatchObject({ status: { $ne: 'ARCHIVED' } });
  });

  it('shows archived tickets under their own filter', async () => {
    const { repo, lastFilter } = repository();

    await repo.findPaginated({ ...base, isAdminList: true, status: 'ARCHIVED' });

    expect(lastFilter()).toMatchObject({ status: 'ARCHIVED' });
  });

  it("keeps archived tickets in a user's own list", async () => {
    const { repo, lastFilter } = repository();

    await repo.findPaginated({ ...base, userId: 'user-a' });

    expect(lastFilter()).not.toHaveProperty('status');
  });

  it('searches substrings with every regex character taken literally', async () => {
    const { repo, lastFilter } = repository();

    await repo.findPaginated({ ...base, isAdminList: true, search: 'a.b(' });

    const filter = lastFilter() as { $or: Array<Record<string, { $regex: string }>> };
    expect(filter.$or).toContainEqual({
      reporterEmail: { $regex: String.raw`a\.b\(`, $options: 'i' },
    });
  });
});
