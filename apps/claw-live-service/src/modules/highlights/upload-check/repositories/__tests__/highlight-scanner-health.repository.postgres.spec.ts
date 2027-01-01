import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../../infrastructure/database/prisma/prisma.service';

import { HighlightScannerHealthRepository } from '../highlight-scanner-health.repository';

describe.skipIf(!specDatabaseUrl)('HighlightScannerHealthRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: HighlightScannerHealthRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new HighlightScannerHealthRepository(prisma);
  });

  afterAll(async () => close());

  it('keeps the newest probe in one row, in UTC', async () => {
    const built = new Date('2026-02-03T04:05:06Z');
    const before = Date.now();
    await repository.save({ reachable: true, signatureVersion: 7, signatureBuiltAt: built });
    const first = await repository.read();
    expect(first).toMatchObject({ reachable: true, signatureBuiltAt: built });
    expect(Math.abs(first!.checkedAt.getTime() - before)).toBeLessThan(60_000);

    await repository.save({ reachable: false, signatureVersion: null, signatureBuiltAt: null });
    expect(await repository.read()).toMatchObject({ reachable: false, signatureBuiltAt: null });
    expect(await prisma.orm.public.HighlightScannerHealth.all()).toHaveLength(1);
  });
});
