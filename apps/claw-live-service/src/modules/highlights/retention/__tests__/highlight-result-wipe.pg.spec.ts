import type { InputJsonObject } from '../../contracts/types/highlight-json.types';
import {
  openPgDatabase,
  type PgDatabase,
  runStatement,
} from '../../__tests__/support/highlight-pg.helper';
import { requireRow } from '@claw/shared-utilities';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { highlightPolicySchema } from '../../policy/schemas/highlight-policy.schema';
import { HighlightResultWipeRepository } from '../repositories/highlight-result-wipe.repository';
import { highlightRetentionCutoffs } from '../utilities/highlight-cutoffs.utility';

// ADR-249 on REAL Postgres: the migration, and a wipe that removes every result and leaves the job,
// its money rows and its audit rows exactly as they were. Skipped unless
// HIGHLIGHT_PG_SPEC_OWNER_URL names the owner of a THROWAWAY database with the live-service
// migrations applied (never the app's own database): it empties the highlight tables.

const OWNER_URL = process.env['HIGHLIGHT_PG_SPEC_OWNER_URL'] ?? '';
// The released data step (the Prisma 8 baseline holds no data steps); relative to the workspace.
const MIGRATION = readFileSync(
  'src/modules/highlights/retention/__tests__/fixtures/20261201150000_highlight_result_retention.sql',
  'utf8',
);
const POLICY_BLOCK = MIGRATION.slice(MIGRATION.indexOf('DO $$'));

const require = createRequire(import.meta.url);
const seeder = require('../../../../../prisma/seeders/highlight-policy.seeder.cjs') as {
  DEFAULT_POLICY_CONFIG: Record<string, unknown>;
};

const HOUR = 3_600_000;
const FINISHED = new Date('2026-12-01T10:00:00.000Z');
const DEADLINE = new Date(FINISHED.getTime() + 2 * HOUR);
/** A job that finished before this rule: the 7 days it was given. */
const OLD_DEADLINE = new Date(FINISHED.getTime() + 7 * 24 * HOUR);

let prisma: PgDatabase;
let repository: HighlightResultWipeRepository;

describe.skipIf(OWNER_URL === '')('the two-hour result rule on real Postgres', () => {
  beforeAll(() => {
    prisma = openPgDatabase(OWNER_URL);
    repository = new HighlightResultWipeRepository(prisma as never);
  });

  const empty = async (): Promise<void> => {
    await prisma.orm.public.HighlightJob.where((row) => row.id.isNotNull()).deleteAndCount();
    await prisma.orm.public.HighlightUsageCharge.where((row) =>
      row.id.isNotNull(),
    ).deleteAndCount();
    await prisma.orm.public.HighlightProviderCost.where((row) =>
      row.id.isNotNull(),
    ).deleteAndCount();
    await prisma.orm.public.HighlightRightsAttestation.where((row) =>
      row.id.isNotNull(),
    ).deleteAndCount();
    await prisma.orm.public.HighlightPolicyVersion.where((row) =>
      row.id.isNotNull(),
    ).deleteAndCount();
  };

  beforeEach(empty);

  afterAll(async () => {
    await empty();
    await prisma.close();
  });

  describe('the policy migration', () => {
    const rows = () =>
      prisma.orm.public.HighlightPolicyVersion.orderBy((row) => row.version.asc()).all();
    const publish = (): Promise<unknown> => runStatement(prisma, POLICY_BLOCK);
    const stored = { ...seeder.DEFAULT_POLICY_CONFIG, featureEnabled: true };
    const store = (config: object) =>
      prisma.orm.public.HighlightPolicyVersion.create({
        version: 4,
        activeKey: 'active',
        config: config as InputJsonObject,
      });

    it('publishes a new active version that differs in the download time only', async () => {
      await store(stored);

      await publish();

      const [previous, next] = await rows();
      expect(previous).toMatchObject({ version: 4, activeKey: null, config: stored });
      expect(next).toMatchObject({
        version: 5,
        activeKey: 'active',
        createdBy: null,
        config: { ...stored, resultRetentionHours: 2 },
      });
      expect(highlightPolicySchema.safeParse(next?.config).success).toBe(true);
      // The old version stays readable: jobs pinned to it, and a rollback.
      expect(highlightPolicySchema.safeParse(previous?.config).success).toBe(true);
    });

    it("leaves a value of the administrator's own alone", async () => {
      await store({ ...stored, resultRetentionHours: 6 });
      await publish();
      expect(await rows()).toHaveLength(1);
    });

    it('does nothing on an empty table and nothing on a second run', async () => {
      await publish();
      expect(await rows()).toHaveLength(0);
      await store(stored);
      await publish();
      await publish();
      expect(await rows()).toHaveLength(2);
    });
  });

  async function seed(id: string, clipsExpireAt: Date, extra: Record<string, unknown> = {}) {
    await prisma.orm.public.HighlightJob.create({
      id,
      userId: 'u1',
      planSlug: 'pro',
      status: 'COMPLETED',
      idempotencyKey: `key-${id}`,
      requestHash: 'hash',
      sourceUrl: 'https://vimeo.com/1',
      sourceIdentity: 'a'.repeat(64),
      platform: 'VIMEO',
      watchUrl: 'https://vimeo.com/1',
      title: 'The source title',
      durationMs: 600_000,
      outputLanguage: 'en',
      aspect: 'PORTRAIT',
      clipCount: 1,
      clipMinMs: 20_000,
      clipMaxMs: 60_000,
      categories: ['CLUTCH'],
      policyVersion: 4,
      estimateLowMicroUsd: 1n,
      estimateHighMicroUsd: 2n,
      approvedMaxMicroUsd: 1000n,
      chargedMicroUsd: 700n,
      finishedAt: FINISHED,
      clipsExpireAt,
      contextBrief: { topic: 'GENERATED brief' },
      ...extra,
    });
    await prisma.orm.public.HighlightCandidate.create({
      id: `${id}-cand`,
      jobId: id,
      candidateKey: 'c1',
      startMs: 0,
      endMs: 30_000,
      category: 'CLUTCH',
      reason: 'GENERATED reason',
      evidence: [{ atMs: 1, note: 'GENERATED evidence' }],
      details: { why: 'GENERATED details' },
      votes: (votes) =>
        votes.create([{ modelPosition: 0, score: 80, comment: 'GENERATED comment', details: {} }]),
    });
    await prisma.orm.public.HighlightClip.create({
      id: `${id}-clip`,
      jobId: id,
      candidateId: `${id}-cand`,
      rank: 1,
      startMs: 0,
      endMs: 30_000,
      category: 'CLUTCH',
      status: 'READY',
      language: 'en',
      title: 'GENERATED title',
      description: 'GENERATED description',
      tags: 'GENERATED,tags',
      explanation: { reason: 'GENERATED why' },
      captions: { cues: ['GENERATED caption'] },
      renditions: (renditions) =>
        renditions.create([
          {
            id: `${id}-rendition`,
            aspect: 'PORTRAIT',
            status: 'READY',
            spec: { caption: 'GENERATED layout' },
          },
        ]),
    });
    for (const [kind, name] of [
      ['CLIP_VIDEO', 'v.mp4'],
      ['THUMBNAIL', 't.jpg'],
      ['CAPTIONS', 'c.srt'],
      ['SOURCE', 'source.mp4'],
    ] as const) {
      await prisma.orm.public.HighlightAsset.create({
        jobId: id,
        kind,
        relativePath: `clips/${id}/${name}`,
        sha256: 'x',
      });
    }
    await prisma.orm.public.HighlightTranscriptSegment.create({
      jobId: id,
      seq: 0,
      startMs: 0,
      endMs: 1000,
      text: 'GENERATED speech',
    });
    await prisma.orm.public.HighlightObservation.create({
      jobId: id,
      unitKey: 'w:0',
      startMs: 0,
      endMs: 1000,
      modelKey: 'm',
      summary: 'GENERATED observation',
    });
    await prisma.orm.public.HighlightResearchNote.create({
      jobId: id,
      query: 'q',
      title: 'GENERATED note',
      snippet: 's',
      host: 'h',
    });
    await prisma.orm.public.HighlightSignalBucket.create({ jobId: id, bucketIndex: 0, data: {} });
    await prisma.orm.public.HighlightWorkUnit.create({
      jobId: id,
      stage: 'COPY',
      unitKey: 'clip:1',
      status: 'DONE',
      input: { prompt: 'GENERATED input' },
      result: { title: 'GENERATED result' },
    });
    await prisma.orm.public.HighlightModelCall.create({
      requestId: `hlm:${id}:u:0`,
      jobId: id,
      stage: 'COPY',
      provider: 'p',
      model: 'm',
      reply: { title: 'GENERATED reply' },
      chargedMicroUsd: 300n,
      costDisclosed: true,
    });
    await prisma.orm.public.HighlightSpendReservation.create({
      jobId: id,
      userId: 'u1',
      kind: 'MODEL',
      reservationKey: `hlm:${id}:u:0`,
      generation: 1,
      reservedMicroUsd: 400n,
      countedMicroUsd: 300n,
      settledAt: FINISHED,
    });
    await prisma.orm.public.HighlightUsageCharge.create({
      idempotencyKey: `hl:${id}-rendition:1`,
      userId: 'u1',
      jobId: id,
      kind: 'RENDER',
      units: 1,
      microUsd: 400n,
      policyVersion: 4,
    });
    await prisma.orm.public.HighlightProviderCost.create({
      idempotencyKey: `cost-${id}`,
      jobId: id,
      provider: 'p',
      costMicroUsd: 5n,
    });
    await prisma.orm.public.HighlightRightsAttestation.create({
      userId: 'u1',
      jobId: id,
      version: 'v1',
      stage: 'CREATE',
      sourceHash: 'h',
    });
  }

  async function publication(jobId: string, id: string, extra: Record<string, unknown>) {
    await prisma.orm.public.HighlightPublication.create({
      id,
      jobId,
      clipId: `${jobId}-clip`,
      renditionId: `${jobId}-rendition`,
      userId: 'u1',
      idempotencyKey: id,
      title: 'GENERATED upload title',
      description: 'GENERATED upload description',
      tags: 'GENERATED',
      language: 'en',
      visibility: 'PRIVATE',
      madeForKids: false,
      paidPromotion: false,
      syntheticMedia: false,
      ...extra,
    });
  }

  /** Everything money and audit read, as one value to compare before and after. */
  async function money(jobId: string): Promise<unknown> {
    const [job, charges, costs, spend, rights, calls] = await Promise.all([
      prisma.orm.public.HighlightJob.where({ id: jobId })
        .select(
          'status',
          'userId',
          'chargedMicroUsd',
          'approvedMaxMicroUsd',
          'estimateHighMicroUsd',
          'policyVersion',
          'finishedAt',
          'clipsExpireAt',
          'title',
        )
        .first()
        .then((row) => requireRow(row, 'HighlightJob')),
      prisma.orm.public.HighlightUsageCharge.where({ jobId }).all(),
      prisma.orm.public.HighlightProviderCost.where({ jobId }).all(),
      prisma.orm.public.HighlightSpendReservation.where({ jobId }).all(),
      prisma.orm.public.HighlightRightsAttestation.where({ jobId }).all(),
      prisma.orm.public.HighlightModelCall.where({ jobId })
        .select('requestId', 'chargedMicroUsd', 'costDisclosed')
        .all(),
    ]);
    return { job, charges, costs, spend, rights, calls };
  }

  /** Every stored row of the job that may hold generated text. */
  async function everything(jobId: string): Promise<string> {
    const where = { jobId };
    const rows = await Promise.all([
      prisma.orm.public.HighlightJob.where({ id: jobId }).select('contextBrief').all(),
      prisma.orm.public.HighlightClip.where(where).all(),
      prisma.orm.public.HighlightRendition.where((row) => row.clip.some(where)).all(),
      prisma.orm.public.HighlightPublication.where(where)
        .select('title', 'description', 'tags')
        .all(),
      prisma.orm.public.HighlightCandidate.where(where).all(),
      prisma.orm.public.HighlightVote.where((row) => row.candidate.some(where)).all(),
      prisma.orm.public.HighlightTranscriptSegment.where(where).all(),
      prisma.orm.public.HighlightObservation.where(where).all(),
      prisma.orm.public.HighlightResearchNote.where(where).all(),
      prisma.orm.public.HighlightWorkUnit.where(where).all(),
      prisma.orm.public.HighlightModelCall.where(where).select('reply').all(),
    ]);
    return JSON.stringify(rows, (_key, value: unknown) =>
      typeof value === 'bigint' ? String(value) : value,
    );
  }

  const due = (now: Date) =>
    repository.findDue(
      highlightRetentionCutoffs(now, seeder.DEFAULT_POLICY_CONFIG as never),
      [],
      10,
    );

  describe('the wipe', () => {
    beforeEach(async () => {
      await seed('new', DEADLINE);
      await seed('old', OLD_DEADLINE);
    });

    it('is due exactly at the deadline, and never early for a job finished before the rule', async () => {
      await expect(due(new Date(DEADLINE.getTime() - 1))).resolves.toEqual([]);
      await expect(due(DEADLINE)).resolves.toEqual(['new']);
      await expect(due(new Date(OLD_DEADLINE.getTime() - 1))).resolves.toEqual(['new']);
      await expect(due(OLD_DEADLINE)).resolves.toEqual(['new', 'old']);
    });

    it('takes no job that is still running or being deleted', async () => {
      await prisma.orm.public.HighlightJob.where({ id: 'new' }).updateFirst({ status: 'DELETING' });
      await expect(due(DEADLINE)).resolves.toEqual([]);
      await expect(repository.scrub('new', DEADLINE)).resolves.toBe(false);
      expect(await everything('new')).toContain('GENERATED title');
    });

    it('removes every generated result and changes no money or audit row', async () => {
      const before = await money('new');
      const neighbour = await everything('old');

      await expect(repository.scrub('new', DEADLINE)).resolves.toBe(true);

      expect(await everything('new')).not.toContain('GENERATED');
      expect(await money('new')).toEqual(before);
      // The job that finished earlier, with days left, is byte for byte what it was.
      expect(await everything('old')).toBe(neighbour);
      await expect(
        prisma.orm.public.HighlightClip.where({ id: 'new-clip' })
          .first()
          .then((row) => requireRow(row, 'HighlightClip')),
      ).resolves.toMatchObject({ status: 'EXPIRED', title: '', startMs: 0, endMs: 30_000 });
      await expect(
        prisma.orm.public.HighlightVote.where((row) => row.candidate.some({ jobId: 'new' })).all(),
      ).resolves.toMatchObject([{ score: 80, comment: null }]);
    });

    it('can run twice, and lists the clip files, not the source, to delete', async () => {
      await repository.scrub('new', DEADLINE);
      await expect(repository.scrub('new', DEADLINE)).resolves.toBe(true);
      const files = await repository.listResultFiles('new');
      expect(files.map((file) => file.relativePath).sort()).toEqual([
        'clips/new/c.srt',
        'clips/new/t.jpg',
        'clips/new/v.mp4',
      ]);
      for (const file of files) await repository.markFileDeleted(file.id, DEADLINE);
      await expect(repository.listResultFiles('new')).resolves.toEqual([]);

      await repository.markWiped('new', DEADLINE);

      await expect(due(DEADLINE)).resolves.toEqual([]);
      await expect(repository.scrub('new', DEADLINE)).resolves.toBe(false);
    });

    it('ends uploads that have not sent their file, and leaves the rest to the uploader', async () => {
      const past = new Date(DEADLINE.getTime() - HOUR);
      const future = new Date(DEADLINE.getTime() + HOUR);
      await publication('new', 'waiting', { status: 'QUEUED' });
      await publication('new', 'quota', { status: 'WAITING_QUOTA' });
      await publication('new', 'orphan', { status: 'UPLOADING', leaseExpiresAt: past });
      await publication('new', 'sending', { status: 'UPLOADING', leaseExpiresAt: future });
      await publication('new', 'all-sent', {
        status: 'QUEUED',
        uploadSessionCipher: 'sealed',
        bytesSent: 10n,
        totalBytes: 10n,
      });
      await publication('new', 'done', { status: 'PUBLISHED', videoId: 'yt1' });

      await repository.scrub('new', DEADLINE);

      const rows = await prisma.orm.public.HighlightPublication.where({ jobId: 'new' })
        .orderBy((row) => row.id.asc())
        .select('id', 'status', 'errorCode', 'videoId', 'title')
        .all();
      expect(rows.map((row) => [row.id, row.status, row.errorCode])).toEqual([
        ['all-sent', 'QUEUED', null],
        ['done', 'PUBLISHED', null],
        ['orphan', 'FAILED', 'HIGHLIGHT_RESULTS_EXPIRED'],
        ['quota', 'FAILED', 'HIGHLIGHT_RESULTS_EXPIRED'],
        ['sending', 'UPLOADING', null],
        ['waiting', 'FAILED', 'HIGHLIGHT_RESULTS_EXPIRED'],
      ]);
      expect(rows.every((row) => row.title === '')).toBe(true);
      expect(rows.find((row) => row.id === 'done')?.videoId).toBe('yt1');
    });
  });
});
