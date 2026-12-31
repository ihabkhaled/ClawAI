import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../../infrastructure/database/prisma/prisma.service';

import { HighlightRefundRepository } from '../highlight-refund.repository';

describe.skipIf(!specDatabaseUrl)('HighlightRefundRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: HighlightRefundRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new HighlightRefundRepository(prisma);
  });

  afterAll(async () => close());

  // Due in 1965: the only refunds that old in the shared database.
  const now = new Date('1965-06-01T00:00:00Z');
  const refund = async (nextAttemptAt: Date): Promise<string> => {
    const jobId = randomUUID();
    await prisma.orm.public.HighlightJobRefund.create({
      jobId,
      userId: 'user-1',
      jobCreatedAt: nextAttemptAt,
      holds: [],
      nextAttemptAt,
    });
    return jobId;
  };
  const read = (jobId: string) => prisma.orm.public.HighlightJobRefund.where({ jobId }).first();

  it('lets one caller claim a due refund and save its progress until it completes', async () => {
    const second = await refund(new Date('1965-02-01'));
    const first = await refund(new Date('1965-01-01'));
    const future = await refund(new Date('2999-01-01'));
    const due = await repository.findDue(now, 10);
    expect(due.map((row) => row.jobId)).toEqual([first, second]);
    expect(due.map((row) => row.jobId)).not.toContain(future);

    const retryAt = new Date('1965-07-01');
    expect(await repository.claim(due[0]!, retryAt)).toBe(true);
    expect(await repository.claim(due[0]!, retryAt)).toBe(false);
    expect(await read(first)).toMatchObject({ attempts: 1, nextAttemptAt: retryAt });
    await repository.save(first, {
      refundedMicroUsd: 42n,
      completedAt: now,
      nextAttemptAt: retryAt,
    });
    await repository.save(first, {
      refundedMicroUsd: 1n,
      completedAt: null,
      nextAttemptAt: retryAt,
    });
    expect(await read(first)).toMatchObject({
      refundedMicroUsd: 42n,
      completedAt: now,
      nextAttemptAt: retryAt,
    });
  });

  it('cancels only the unsettled charges it names', async () => {
    const owe = async (settledAt: Date | null): Promise<string> => {
      const chargeKey = randomUUID();
      await prisma.orm.public.LiveOwedCharge.create({
        chargeKey,
        userId: 'user-1',
        surface: 'highlight',
        nextAttemptAt: now,
        settledAt,
      });
      return chargeKey;
    };
    const open = await owe(null);
    const settled = await owe(now);
    const other = await owe(null);

    await repository.cancelOwed([open, settled]);

    const outcome = async (chargeKey: string) =>
      (await prisma.orm.public.LiveOwedCharge.where({ chargeKey }).first())?.outcome;
    expect(await outcome(open)).toBe('NOTHING_DUE');
    expect(await outcome(settled)).toBeNull();
    expect(await outcome(other)).toBeNull();
  });
});
