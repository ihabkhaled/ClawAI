import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../../infrastructure/database/prisma/prisma.service';
import { seedClip, seedJob } from '../../../__tests__/support/highlight-rows';
import { HighlightOutboxRepository } from '../highlight-outbox.repository';

describe.skipIf(!specDatabaseUrl)('HighlightOutboxRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: HighlightOutboxRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new HighlightOutboxRepository(prisma);
  });

  afterAll(async () => close());

  it('lists ended jobs with a due marker and clears only the marker it read', async () => {
    const marker = new Date('1962-01-01T00:00:00Z');
    const now = new Date('1963-01-01T00:00:00Z');
    const done = await seedJob(prisma, { status: 'COMPLETED', finishedEventPendingAt: marker });
    const running = await seedJob(prisma, { status: 'RUNNING', finishedEventPendingAt: marker });
    await seedClip(prisma, done);

    const due = await repository.findDue(now, 10);
    expect(due.map((job) => job.id)).toEqual([done]);
    expect(due.map((job) => job.id)).not.toContain(running);
    expect(due[0]?.clips.map((clip) => clip.status)).toEqual(['READY']);

    await repository.moveMarker(done, new Date('1961-01-01'), null);
    expect(await repository.findDue(now, 10)).toHaveLength(1);
    await repository.moveMarker(done, marker, null);
    expect(await repository.findDue(now, 10)).toEqual([]);
  });
});
