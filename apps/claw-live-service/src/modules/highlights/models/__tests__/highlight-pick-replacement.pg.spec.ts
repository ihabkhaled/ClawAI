import { requireRow } from '@claw/shared-utilities';
import { openPgDatabase, type PgDatabase } from '../../__tests__/support/highlight-pg.helper';
import 'reflect-metadata';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { seedJob } from '../../engine/__tests__/support/highlight-engine-world';
import { HighlightJobRepository } from '../../jobs/repositories/highlight-job.repository';
import { toHighlightJobDetail } from '../../jobs/utilities/highlight-job-view.utility';
import { HighlightPickReplacementRepository } from '../repositories/highlight-pick-replacement.repository';
import { HighlightReplacementSource } from '../constants/highlight-fallback.constants';

// ADR-255's table on REAL Postgres: the two unique keys that make concurrent replacements agree,
// the 1 to 2 check, the cascade, and the read the job view makes. Skipped unless
// HIGHLIGHT_PG_SPEC_OWNER_URL names the owner of a THROWAWAY database that has the live-service
// migrations applied (never the app's own database): it deletes every highlight job.

const OWNER_URL = process.env['HIGHLIGHT_PG_SPEC_OWNER_URL'] ?? '';

let prisma: PgDatabase;
let repository: HighlightPickReplacementRepository;
let jobId: string;

const replacement = (
  position: number,
  sequence: number,
  model: string,
): Parameters<HighlightPickReplacementRepository['create']>[0] => ({
  jobId,
  position,
  sequence,
  provider: 'Q',
  model,
  supportsVision: false,
  replacedProvider: 'provider',
  replacedModel: 'model-a',
  reasonCode: 'CLOUD_PROVIDER_UNAVAILABLE',
  source: HighlightReplacementSource.CATALOG,
});

describe.skipIf(OWNER_URL === '')('pick replacements on real Postgres', () => {
  beforeAll(() => {
    prisma = openPgDatabase(OWNER_URL);
    repository = new HighlightPickReplacementRepository(prisma as never);
  });

  beforeEach(async () => {
    await prisma.orm.public.HighlightJob.where((row) => row.id.isNotNull()).deleteAndCount();
    jobId = await seedJob(prisma, { status: 'RUNNING', planSlug: 'free' });
  });

  afterAll(async () => {
    await prisma.orm.public.HighlightJob.where((row) => row.id.isNotNull()).deleteAndCount();
    await prisma.close();
  });

  it('reads the job’s owner, plan, pinned policy and picks', async () => {
    await expect(repository.jobFacts(jobId)).resolves.toMatchObject({
      jobId,
      userId: 'user-1',
      planSlug: 'free',
      policyVersion: 1,
      picks: [{ position: 0, provider: 'provider', model: 'model-a', supportsVision: true }],
    });
    await expect(repository.jobFacts('missing')).resolves.toBeNull();
  });

  it('the first writer of a sequence stands, and a model serves one pick of the job only', async () => {
    await expect(repository.create(replacement(0, 1, 'stand-in'))).resolves.toBe(true);
    // The same pick and sequence, a moment later, from another replica.
    await expect(repository.create(replacement(0, 1, 'other'))).resolves.toBe(false);
    // Another pick wanting the model that already took over.
    await expect(repository.create(replacement(1, 1, 'stand-in'))).resolves.toBe(false);
    await expect(repository.listForJob(jobId)).resolves.toEqual([
      expect.objectContaining({ position: 0, sequence: 1, provider: 'Q', model: 'stand-in' }),
    ]);
  });

  it('two replicas replacing the same pick at once agree on one row', async () => {
    const results = await Promise.all([
      repository.create(replacement(0, 1, 'one')),
      repository.create(replacement(0, 1, 'two')),
    ]);

    expect(results.filter(Boolean)).toHaveLength(1);
    expect(
      await prisma.orm.public.HighlightPickReplacement.where({ jobId })
        .aggregate((agg) => ({ total: agg.count() }))
        .then((counted) => counted.total),
    ).toBe(1);
  });

  it('refuses a third replacement of a pick', async () => {
    await repository.create(replacement(0, 1, 'a'));
    await repository.create(replacement(0, 2, 'b'));

    await expect(repository.create(replacement(0, 3, 'c'))).rejects.toThrow();
  });

  it('the job view reads it through the real include, and deleting the job removes it', async () => {
    await repository.create(replacement(0, 1, 'stand-in'));

    const stored = await prisma.orm.public.HighlightJob.where({ id: jobId })
      .select('userId')
      .first();
    const row = await new HighlightJobRepository(prisma).findOwned(
      requireRow(stored, 'HighlightJob').userId,
      jobId,
    );
    const view = toHighlightJobDetail(
      row as never,
      {
        rightsAttested: false,
        walletChargeMicroUsd: 0,
        youtubeUpload: 'AVAILABLE',
      } as never,
    );
    expect(view.models).toEqual([
      expect.objectContaining({
        provider: 'Q',
        model: 'stand-in',
        replacedFrom: { provider: 'provider', model: 'model-a' },
      }),
    ]);

    await prisma.orm.public.HighlightJob.where({ id: jobId }).deleteFirst();
    expect(
      await prisma.orm.public.HighlightPickReplacement.where({ jobId })
        .aggregate((agg) => ({ total: agg.count() }))
        .then((counted) => counted.total),
    ).toBe(0);
  });
});
