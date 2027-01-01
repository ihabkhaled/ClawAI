import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { type PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { EntitlementInboxRepository } from '../entitlement-inbox.repository';

describe.skipIf(!specDatabaseUrl)('EntitlementInboxRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let repository: EntitlementInboxRepository;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    close = database.close;
    repository = new EntitlementInboxRepository(prisma);
  });

  afterAll(async () => close());

  const claim = (eventId: string) =>
    repository.claim({
      eventId,
      eventType: 't',
      schemaVersion: 1,
      producer: 'p',
      userId: randomUUID(),
      payloadJson: { nested: { list: [1, 2] } },
      effectiveAt: new Date('2026-12-01T00:00:00.000Z'),
    });
  const row = (eventId: string) =>
    prisma.orm.public.EntitlementInboxEvent.where({ eventId }).first();
  const retryable = async (eventId: string) =>
    (await repository.findRetryable(100_000)).some((event) => event.eventId === eventId);

  it('claims an event once and moves it through its states', async () => {
    const eventId = randomUUID();

    expect(await claim(eventId)).toBe(true);
    expect(await claim(eventId)).toBe(false);
    expect((await row(eventId))?.payloadJson).toEqual({ nested: { list: [1, 2] } });
    expect(await repository.reopenUnfinished(eventId)).toBe(true);
    await repository.markFailed(eventId, 'boom');
    expect(await row(eventId)).toMatchObject({ status: 'FAILED', attempts: 1, lastError: 'boom' });
    expect(await retryable(eventId)).toBe(true);
    expect(await repository.reopenUnfinished(eventId)).toBe(true);
    expect(await retryable(eventId)).toBe(false);
    await repository.markProcessed(eventId);
    expect((await row(eventId))?.status).toBe('PROCESSED');
    expect(await repository.reopenUnfinished(eventId)).toBe(false);
    await repository.markSkipped(eventId);
    expect((await row(eventId))?.status).toBe('SKIPPED');
    await expect(repository.markProcessed('missing')).rejects.toThrow('EntitlementInboxEvent');
  });
});
