import type { InputJsonObject } from '../../contracts/types/highlight-json.types';
import {
  openPgDatabase,
  type PgDatabase,
  queryRows,
  runStatement,
} from '../../__tests__/support/highlight-pg.helper';
import { requireRow } from '@claw/shared-utilities';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

import {
  HighlightErrorCode,
  HighlightPauseReason,
  HighlightStage,
  HighlightRenditionAspect as WireRenditionAspect,
} from '@claw/shared-types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { testWorkerToken } from '../../../../common/utilities/__tests__/highlight-worker-env.helper';
import { highlightWorkerDatabaseUrl } from '../../../../common/utilities/highlight-worker-db.utility';
import {
  HighlightAssetKind,
  HighlightCategory,
  HighlightClipStatus,
  HighlightStage as StoredStage,
} from '../../../../generated/prisma';
import { HighlightNeighbourSide } from '../../analysis/enums/highlight-neighbour-side.enum';
import { HighlightAnalysisRepository } from '../../analysis/repositories/highlight-analysis.repository';
import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import { HighlightCopyRepository } from '../../copy/repositories/highlight-copy.repository';
import {
  createEngine,
  type Engine,
  readJob,
  seedJob,
} from '../../engine/__tests__/support/highlight-engine-world';
import { HighlightFinalizeRepository } from '../../jobs/repositories/highlight-finalize.repository';
import { HighlightMediaRepository } from '../../media/repositories/highlight-media.repository';
import { HighlightPolicyRepository } from '../../policy/repositories/highlight-policy.repository';
import { HighlightRenderRepository } from '../../render/repositories/highlight-render.repository';
import { HighlightScannerHealthRepository } from '../../upload-check/repositories/highlight-scanner-health.repository';
import { HighlightUploadCheckRepository } from '../../upload-check/repositories/highlight-upload-check.repository';
import { HighlightResearchRepository } from '../../research/repositories/highlight-research.repository';
import { HighlightPurgeRepository } from '../../retention/repositories/highlight-purge.repository';
import { HighlightSweepRepository } from '../../retention/repositories/highlight-sweep.repository';
import { HighlightSelectionRepository } from '../../selection/repositories/highlight-selection.repository';
import { HighlightWorkerRoleRepository } from '../repositories/highlight-worker-role.repository';
import { HighlightWorkerRoleService } from '../services/highlight-worker-role.service';

// The worker's database role on REAL Postgres: the API's own provisioning writes it, then every
// write the worker's repositories make runs AS that role, and everything it must not do is tried.
// Skipped unless HIGHLIGHT_PG_SPEC_OWNER_URL names the owner of a THROWAWAY database that has the
// live-service migrations applied (never the app's own database).

const OWNER_URL = process.env['HIGHLIGHT_PG_SPEC_OWNER_URL'] ?? '';
const token = testWorkerToken();

const client = (connectionString: string): PgDatabase => openPgDatabase(connectionString);

let owner: PgDatabase;
let worker: PgDatabase;

function workerUrl(): string {
  const url = new URL(OWNER_URL);
  url.username = 'claw_highlight_worker';
  url.password = '';
  return highlightWorkerDatabaseUrl(url.toString(), token);
}

const sql = (statement: string): Promise<unknown> => runStatement(worker, statement);

async function engineRun(
  handlers: Parameters<typeof createEngine>[1],
  overrides: Record<string, unknown> = {},
): Promise<{ jobId: string; engine: Engine }> {
  const jobId = await seedJob(owner, overrides);
  const engine = createEngine(worker, handlers);
  await engine.pass();
  await engine.reconciler.onModuleDestroy();
  return { jobId, engine };
}

describe.skipIf(OWNER_URL === '')('the highlight worker database role on real Postgres', () => {
  beforeAll(async () => {
    owner = client(OWNER_URL);
    await owner.orm.public.HighlightPublication.where((row) => row.id.isNotNull()).deleteAndCount();
    await owner.orm.public.HighlightJob.where((row) => row.id.isNotNull()).deleteAndCount();
    await owner.orm.public.HighlightTombstone.where((row) =>
      row.jobId.isNotNull(),
    ).deleteAndCount();
    await owner.orm.public.HighlightPolicyVersion.where((row) =>
      row.id.isNotNull(),
    ).deleteAndCount();
    const require = createRequire(import.meta.url);
    const seeder = require('../../../../../prisma/seeders/highlight-policy.seeder.cjs') as {
      DEFAULT_POLICY_CONFIG: object;
    };
    await owner.orm.public.HighlightPolicyVersion.create({
      version: 1,
      activeKey: 'active',
      config: seeder.DEFAULT_POLICY_CONFIG as InputJsonObject,
    });
    const role = new HighlightWorkerRoleService(new HighlightWorkerRoleRepository(owner as never));
    // Twice: every API boot writes it again over the existing role.
    await expect(role.provision(token, 10)).resolves.toBe(true);
    await expect(role.provision(token, 10)).resolves.toBe(true);
    worker = client(workerUrl());
  }, 60_000);

  afterAll(async () => {
    await worker?.close();
    await owner?.close();
  });

  it('logs in with the derived password as a role with no power of its own', async () => {
    await expect(
      queryRows(worker, 'SELECT current_user::text AS name', { name: 'pg/text@1' }),
    ).resolves.toEqual([{ name: 'claw_highlight_worker' }]);
    await expect(
      queryRows(
        owner,
        `SELECT rolsuper, rolcreaterole, rolcreatedb, rolreplication, rolbypassrls,
        (SELECT count(*)::int FROM pg_auth_members WHERE member = r.oid) AS memberships
        FROM pg_roles r WHERE rolname = 'claw_highlight_worker'`,
        {
          rolsuper: 'pg/bool@1',
          rolcreaterole: 'pg/bool@1',
          rolcreatedb: 'pg/bool@1',
          rolreplication: 'pg/bool@1',
          rolbypassrls: 'pg/bool@1',
          memberships: 'pg/int4@1',
        },
      ),
    ).resolves.toEqual([
      {
        rolsuper: false,
        rolcreaterole: false,
        rolcreatedb: false,
        rolreplication: false,
        rolbypassrls: false,
        memberships: 0,
      },
    ]);
    const wrong = new URL(workerUrl());
    wrong.password = 'not-the-derived-password';
    const stranger = client(wrong.toString());
    await expect(queryRows(stranger, 'SELECT 1 AS one', { one: 'pg/int4@1' })).rejects.toThrow();
    await stranger.close();
  });

  it('runs the real engine: claim, units, stages and completion', async () => {
    const { jobId } = await engineRun({});
    const job = await readJob(owner, jobId);
    expect(job.failureCode).toBeNull();
    expect(job.status).toMatch(/^COMPLETED/u);
    expect(job.finishedAt).not.toBeNull();
  }, 60_000);

  it('runs the real engine: pause, failure, cancel and delete', async () => {
    const paused = await engineRun({
      handlers: {
        [HighlightStage.ACQUIRE]: {
          runUnit: async () => ({
            kind: HighlightUnitOutcomeKind.PAUSE,
            reason: HighlightPauseReason.CREDITS,
          }),
        },
      },
    });
    expect((await readJob(owner, paused.jobId)).status).toBe('PAUSED_CREDITS');
    await owner.orm.public.HighlightJob.where({ id: paused.jobId }).updateFirst({
      sourceExpiresAt: new Date(Date.now() - 1000),
    });
    const sweeping = createEngine(worker);
    await sweeping.pass();
    await sweeping.reconciler.onModuleDestroy();
    expect((await readJob(owner, paused.jobId)).status).toBe('FAILED');

    const failed = await engineRun({
      handlers: {
        [HighlightStage.SCAN]: {
          runUnit: async () => ({
            kind: HighlightUnitOutcomeKind.FAIL,
            errorCode: HighlightErrorCode.HIGHLIGHT_STAGE_FAILED,
          }),
        },
      },
    });
    expect((await readJob(owner, failed.jobId)).status).toBe('FAILED');

    const cancelled = await engineRun({}, { status: 'CANCELLING', cancelRequestedAt: new Date() });
    expect((await readJob(owner, cancelled.jobId)).status).toBe('CANCELLED');
  }, 60_000);

  it('makes every write the stages make', async () => {
    const jobId = await seedJob(owner, { status: 'RUNNING' });
    const db = worker as never;
    const media = new HighlightMediaRepository(db);
    await media.withDiskLock(async (tx) => {
      await media.reservations(tx);
      await media.assetBytesByJob(tx);
      await media.jobExists(jobId, tx);
      await media.setReservation(jobId, 10n, tx);
      await media.reservedBytes(jobId, tx);
    });
    const asset = {
      jobId,
      kind: HighlightAssetKind.SOURCE,
      relativePath: `work/${jobId}/source.mp4`,
      bytes: 1n,
      sha256: 'a',
      producerStage: StoredStage.ACQUIRE,
      expiresAt: null,
    };
    await worker.transaction(async (tx) => {
      await media.saveSignalBucket(tx, jobId, 0, [] as never);
      await media.saveSignalBucket(tx, jobId, 0, [] as never);
      await media.findByPath(tx, asset.relativePath);
      const created = await media.createAsset(tx, asset);
      await media.replaceAsset(tx, created.id, asset);
    });
    await media.newestAsset(jobId, HighlightAssetKind.SOURCE);
    await media.liveAssets(jobId, [HighlightAssetKind.SOURCE]);

    const analysis = new HighlightAnalysisRepository(db);
    const segment = {
      seq: 0,
      startMs: 0,
      endMs: 1000,
      text: 'hi',
      language: 'en',
      isLyric: false,
      pauses: [{ startMs: 200, endMs: 500 }],
    };
    await worker.transaction(async (tx) => {
      await analysis.saveSegment(tx, jobId, segment);
      // A second write, with nothing measured, keeps the column NULL.
      await analysis.saveSegment(tx, jobId, { ...segment, pauses: null });
      await analysis.findNeighbourSegment(tx, jobId, 1, HighlightNeighbourSide.BEFORE);
      await analysis.setSegmentText(tx, jobId, 0, 'hello');
      await analysis.removeSegment(tx, jobId, 1);
      await analysis.recordTranscriptionCost(tx, jobId, {
        key: `hl-stt:${randomUUID()}`,
        provider: 'stt',
        model: 'stt-1',
        seconds: 10,
        costMicroUsd: '5',
        latencyMs: 3,
      });
      const row = {
        unitKey: 'window:0#0',
        modelKey: 'm',
        startMs: 0,
        endMs: 1000,
        summary: 's',
        events: [],
      };
      await analysis.replaceObservations(tx, jobId, 'window:0', [row]);
      await analysis.replaceObservations(tx, jobId, 'window:0', [row]);
    });
    await analysis.listSignalData(jobId);
    await analysis.listScanResults(jobId);
    await analysis.listSpeech(jobId, { startMs: 0, endMs: 5000 });
    // Speech cost booked as the reply arrives, outside the unit's commit: once for each key, and
    // read back so a blocked piece is not sent again.
    const blockedCall = {
      key: `hl-stt-blocked:${jobId}:10011:${randomUUID()}`,
      provider: 'stt',
      model: 'stt-1',
      seconds: 9,
      costMicroUsd: null,
      latencyMs: 4,
      succeeded: false,
      estimated: true,
      inputTokens: 278,
      outputTokens: 0,
    };
    await analysis.recordSpeechCosts(jobId, [blockedCall]);
    await analysis.recordSpeechCosts(jobId, [blockedCall]);
    await expect(analysis.listBlockedPieceSeqs(jobId)).resolves.toEqual(new Set([10_011]));
    await expect(
      owner.orm.public.HighlightProviderCost.where({
        idempotencyKey: blockedCall.key,
        estimated: true,
      })
        .aggregate((agg) => ({ total: agg.count() }))
        .then((counted) => counted.total),
    ).resolves.toBe(1);

    const research = new HighlightResearchRepository(db);
    await worker.transaction(async (tx) => {
      const note = { query: 'q', title: 't', snippet: 's', host: 'h', url: null };
      await research.replaceNotes(tx, jobId, 'q', [note]);
      await research.replaceNotes(tx, jobId, 'q', [note]);
      await research.saveBrief(tx, jobId, {} as never);
    });
    await research.listNotes(jobId);

    const selection = new HighlightSelectionRepository(db);
    await worker.transaction((tx) =>
      selection.createCandidates(tx, [
        {
          jobId,
          candidateKey: 'c1',
          startMs: 0,
          endMs: 30_000,
          category: HighlightCategory.BEST_SCENE,
          reason: 'r',
        },
      ]),
    );
    const candidate = (await selection.listCandidates(jobId))[0]!;
    await worker.transaction(async (tx) => {
      const vote = { candidateId: candidate.id, category: null, why: 'w' };
      await selection.saveVote(tx, 0, vote as never, { score: 5, details: {} });
      await selection.saveVote(tx, 0, vote as never, { score: 6, details: {} });
      await selection.countClips(tx, jobId);
      await selection.saveVerdict(tx, jobId, {
        candidateId: candidate.id,
        startMs: 0,
        endMs: 30_000,
        category: HighlightCategory.BEST_SCENE,
        finalScore: 1,
        rank: 1,
        details: {},
      } as never);
      await selection.createClip(tx, jobId, 'en', {
        candidateId: candidate.id,
        rank: 1,
        startMs: 0,
        endMs: 30_000,
        category: HighlightCategory.BEST_SCENE,
        title: 't',
        description: 'd',
        tags: 'a,b',
        explanation: {},
      } as never);
    });

    const copy = new HighlightCopyRepository(db);
    const clip = (await copy.listClips(jobId))[0]!;
    await copy.findClip(jobId, clip.id);
    await worker.transaction((tx) =>
      copy.saveCopy(tx, jobId, clip.id, { title: 'n', description: 'd', tags: 'x' }, 'en'),
    );

    const render = new HighlightRenderRepository(db);
    const claimed = await worker.transaction((tx) =>
      render.claimRendition(tx, {
        jobId,
        clipId: clip.id,
        aspect: WireRenditionAspect.PORTRAIT,
        renderVersion: 1,
      }),
    );
    await worker.transaction(async (tx) => {
      await render.saveCaptions(tx, clip.id, {});
      await render.failRendition(tx, claimed!.renditionId, 'HIGHLIGHT_RENDER_FAILED');
      await render.markRenditionReady(tx, {
        renditionId: claimed!.renditionId,
        videoAssetId: 'v',
        thumbnailAssetId: null,
        captionsAssetId: null,
        sizeBytes: 1n,
        durationMs: 1,
        width: 1,
        height: 1,
        spec: {},
      } as never);
    });
    await render.isClipAlive(jobId, clip.id);

    const finalize = new HighlightFinalizeRepository();
    await worker.transaction(async (tx) => {
      await finalize.listClips(tx, jobId);
      await finalize.failUnfinishedRenditions(tx, jobId, 'HIGHLIGHT_RENDER_FAILED');
      await finalize.applyStatuses(tx, [
        { id: clip.id, status: HighlightClipStatus.READY, errorCode: null },
      ]);
      await finalize.applyRanks(tx, [{ id: clip.id, rank: 1 }]);
    });

    const policy = new HighlightPolicyRepository(db);
    await expect(policy.findActive()).resolves.not.toBeNull();
    await expect(policy.findVersion(1)).resolves.not.toBeNull();

    await media.markDeleted(jobId, null, new Date());
    const sweep = new HighlightSweepRepository(db);
    const cutoffs = {
      now: new Date(),
      sourceEndedBefore: new Date(),
      clipsEndedBefore: null,
      jobsEndedBefore: null,
    };
    await sweep.findDueWorkAssets(cutoffs, 10);
    await sweep.markAssetsDeleted(['missing'], new Date());
    await sweep.directoryFacts([jobId], cutoffs);
  }, 60_000);

  it('purges a job being deleted, with its money rows cascading away unread', async () => {
    const jobId = await seedJob(owner, { status: 'DELETING', deleteRequestedAt: new Date() });
    await owner.orm.public.HighlightModelCall.create({
      jobId,
      requestId: `hlm:${jobId}:u:0`,
      stage: 'JUDGE',
      provider: 'p',
      model: 'm',
      reply: {},
      chargedMicroUsd: 1n,
      costDisclosed: true,
    });
    const purge = new HighlightPurgeRepository(worker as never);
    await purge.findCandidate(jobId);
    await purge.listAssets(jobId);
    await expect(purge.deleteWithTombstone(jobId, { status: 'DELETING' })).resolves.toBe(true);
    await expect(
      owner.orm.public.HighlightJob.where({ id: jobId })
        .aggregate((agg) => ({ total: agg.count() }))
        .then((counted) => counted.total),
    ).resolves.toBe(0);
    await expect(
      owner.orm.public.HighlightModelCall.where({ jobId })
        .aggregate((agg) => ({ total: agg.count() }))
        .then((counted) => counted.total),
    ).resolves.toBe(0);
    await expect(
      owner.orm.public.HighlightTombstone.where({ jobId })
        .aggregate((agg) => ({ total: agg.count() }))
        .then((counted) => counted.total),
    ).resolves.toBe(1);
  }, 60_000);

  it.each([
    // Money: nothing to read, nothing to write.
    'SELECT * FROM highlight_usage_charges',
    'DELETE FROM highlight_usage_charges',
    'SELECT * FROM highlight_spend_reservations',
    'UPDATE highlight_spend_reservations SET settled_at = now()',
    'SELECT * FROM highlight_model_calls',
    'DELETE FROM highlight_model_calls',
    // ADR-255: which models replaced a failed pick is the API's alone to write and read.
    'SELECT * FROM highlight_pick_replacements',
    "INSERT INTO highlight_pick_replacements (id, job_id, position, sequence, provider, model, replaced_provider, replaced_model, reason_code, source) VALUES ('x', 'y', 0, 1, 'p', 'm', 'p', 'n', 'c', 'CATALOG')",
    // ADR-257: the user's token holds are the API's alone, as the money is.
    'SELECT * FROM highlight_token_holds',
    "INSERT INTO highlight_token_holds (id, job_id, user_id, hold_key, request_id, generation, estimated_tokens, updated_at) VALUES ('x', 'y', 'z', 'k', 'r', 0, 1, now())",
    "UPDATE highlight_token_holds SET state = 'RELEASED'",
    'DELETE FROM highlight_token_holds',
    // Who a job belongs to, what it may spend, what it costs and which models it uses.
    "UPDATE highlight_jobs SET user_id = 'victim'",
    'UPDATE highlight_jobs SET approved_max_micro_usd = 999999999999',
    'UPDATE highlight_jobs SET charged_micro_usd = 0',
    'UPDATE highlight_jobs SET policy_version = 99',
    "UPDATE highlight_jobs SET plan_slug = 'admin'",
    'UPDATE highlight_jobs SET duration_ms = 1000000000',
    'UPDATE highlight_jobs SET clip_count = 50',
    'UPDATE highlight_jobs SET cancel_requested_at = NULL',
    'UPDATE highlight_jobs SET delete_requested_at = NULL',
    "UPDATE highlight_jobs SET watch_url = 'https://evil.test'",
    "INSERT INTO highlight_jobs (id) VALUES ('forged')",
    "UPDATE highlight_job_models SET model = 'expensive'",
    "INSERT INTO highlight_job_models (id, job_id, position, provider, model) VALUES ('x','x',4,'p','m')",
    "UPDATE highlight_policy_versions SET config = '{}'",
    'DELETE FROM highlight_policy_versions',
    // Other people's secrets and the rest of Live.
    'SELECT * FROM highlight_youtube_accounts',
    'SELECT * FROM highlight_oauth_states',
    'SELECT * FROM highlight_youtube_app_config',
    // ADR-302: the paid fetch service's sealed token and its daily counter are the API's alone.
    'SELECT * FROM highlight_source_fetch_config',
    'UPDATE highlight_source_fetch_config SET enabled = true',
    'SELECT * FROM highlight_source_fetch_days',
    "INSERT INTO highlight_source_fetch_days (day, updated_at) VALUES ('2026-01-01', now())",
    // ADR-270 amendment: the continue counters feed the API's daily limit only.
    'SELECT * FROM highlight_job_continues',
    'DELETE FROM highlight_job_continues',
    'SELECT * FROM highlight_publications',
    'SELECT * FROM highlight_rights_attestations',
    'SELECT * FROM live_viewer_sessions',
    'SELECT * FROM live_usage_charges',
    'SELECT * FROM live_transcript_segments',
    'UPDATE live_policy_versions SET version = 99',
    "UPDATE highlight_tombstones SET user_id = 'victim'",
    'DELETE FROM highlight_tombstones',
    'UPDATE highlight_provider_costs SET cost_micro_usd = 0',
    'DELETE FROM highlight_provider_costs',
    // The server itself: no program, no file, no role, no way around the guards.
    "COPY (SELECT 1) TO PROGRAM 'id'",
    "SELECT pg_read_file('/etc/passwd')",
    'CREATE ROLE intruder SUPERUSER',
    'ALTER ROLE claw_highlight_worker SUPERUSER',
    'SET ROLE claw',
    'SET session_replication_role = replica',
    'ALTER TABLE highlight_jobs DISABLE TRIGGER ALL',
    'DROP TRIGGER highlight_worker_job_guard ON highlight_jobs',
    'CREATE TABLE public.intruder (id int)',
    'GRANT SELECT ON highlight_usage_charges TO claw_highlight_worker',
  ])('refuses: %s', async (statement) => {
    await expect(sql(statement)).rejects.toThrow(/permission denied|must be|42501|not permitted/iu);
  });

  it.each([
    ['COMPLETED', 'RUNNING'],
    ['COMPLETED', 'QUEUED'],
    ['FAILED', 'RUNNING'],
    ['CANCELLED', 'RUNNING'],
    ['COMPLETED_PARTIAL', 'RUNNING'],
    ['PAUSED_CREDITS', 'QUEUED'],
    ['PAUSED_CREDITS', 'RUNNING'],
    ['CANCELLING', 'RUNNING'],
    ['RUNNING', 'QUEUED'],
    ['RUNNING', 'DELETING'],
    ['COMPLETED', 'DELETING'],
    ['DELETING', 'RUNNING'],
  ])('the guard refuses to move a %s job to %s', async (from, to) => {
    const jobId = await seedJob(owner, { status: from });
    await expect(
      sql(`UPDATE highlight_jobs SET status = '${to}' WHERE id = '${jobId}'`),
    ).rejects.toThrow(/highlight engine/u);
    expect((await readJob(owner, jobId)).status).toBe(from);
  });

  it('the guards stop a rewound fence, a stray delete, a forged tombstone and a forged cost', async () => {
    const jobId = await seedJob(owner, { status: 'RUNNING', generation: 5 });
    await expect(
      sql(`UPDATE highlight_jobs SET generation = 4 WHERE id = '${jobId}'`),
    ).rejects.toThrow(/fence|generation/u);
    await expect(sql(`DELETE FROM highlight_jobs WHERE id = '${jobId}'`)).rejects.toThrow(
      /being deleted/u,
    );
    const tombstone = (id: string, user: string): string =>
      `INSERT INTO highlight_tombstones (job_id, user_id, job_created_at) VALUES ('${id}', '${user}', now())`;
    await expect(sql(tombstone(jobId, 'user-1'))).rejects.toThrow(/tombstone/u);
    await expect(sql(tombstone('nobody', 'victim'))).rejects.toThrow(/tombstone/u);
    const cost = (stage: string, amount: number): string =>
      `INSERT INTO highlight_provider_costs (id, idempotency_key, job_id, stage, provider, units, cost_micro_usd, succeeded)
       VALUES ('${randomUUID()}', '${randomUUID()}', '${jobId}', '${stage}', 'p', 1, ${String(amount)}, true)`;
    await expect(sql(cost('OBSERVE', 1))).rejects.toThrow(/speech cost/u);
    await expect(sql(cost('TRANSCRIBE', -1_000_000))).rejects.toThrow(/speech cost/u);
    // Whether a cost reaches the user's money limit is the API's to say, never the worker's.
    await expect(
      sql(
        `INSERT INTO highlight_provider_costs (id, idempotency_key, job_id, stage, provider, platform_record_due)
         VALUES ('${randomUUID()}', '${randomUUID()}', '${jobId}', 'TRANSCRIBE', 'p', false)`,
      ),
    ).rejects.toThrow(/speech cost/u);
    // The owner (the API) is never held back by the guards.
    await owner.orm.public.HighlightJob.where({ id: jobId }).updateFirst({ status: 'DELETING' });
    await owner.orm.public.HighlightJob.where({ id: jobId }).deleteFirst();
  });
  it('the scanner health row (ADR-259 amendment): the worker upserts the one row, the API reads it back', async () => {
    const asWorker = new HighlightScannerHealthRepository(worker as never);
    const builtAt = new Date(Date.UTC(2026, 11, 2, 8, 23, 5));
    await asWorker.save({ reachable: true, signatureVersion: 27_840, signatureBuiltAt: builtAt });
    const read = await new HighlightScannerHealthRepository(owner as never).read();
    expect(read?.reachable).toBe(true);
    expect(read?.signatureBuiltAt?.toISOString()).toBe(builtAt.toISOString());
    expect(Math.abs(Date.now() - (read?.checkedAt.getTime() ?? 0))).toBeLessThan(60_000);
    await asWorker.save({ reachable: false, signatureVersion: null, signatureBuiltAt: null });
    await expect(asWorker.read()).resolves.toMatchObject({
      reachable: false,
      signatureBuiltAt: null,
    });
    await expect(
      sql(
        `INSERT INTO highlight_scanner_health (id, reachable, checked_at) VALUES ('other', true, now())`,
      ),
    ).rejects.toThrow(/one_row|check constraint/u);
    await expect(sql('DELETE FROM highlight_scanner_health')).rejects.toThrow(/permission denied/u);
  });

  it('the upload check (ADR-259): the worker claims, passes, refuses and retries under its fence, and nothing more', async () => {
    const checks = new HighlightUploadCheckRepository(worker as never);
    const queue = async (userId: string): Promise<string> => {
      const row = await owner.orm.public.HighlightUpload.create({
        userId,
        extension: 'mp4',
        sizeBytes: 1000n,
        chunkBytes: 4_194_304,
        totalChunks: 1,
        received: new Uint8Array(1),
        status: 'VALIDATING',
        checkMaxSeconds: 1800,
        checkMaxHeight: 1080,
        checkMaxBytes: 4_294_967_296n,
        checkQueuedAt: new Date(),
      });
      return row.id;
    };
    await owner.orm.public.HighlightUpload.where((row) => row.id.isNotNull()).deleteAndCount();
    const first = await queue('user-a');
    // Not queued yet (still receiving): never claimed.
    await owner.orm.public.HighlightUpload.create({
      userId: 'user-b',
      extension: 'mp4',
      sizeBytes: 10n,
      chunkBytes: 1,
      totalChunks: 1,
      received: new Uint8Array(1),
    });
    const claim = await checks.claimNext('worker-1', 90_000);
    expect(claim).toMatchObject({ id: first, generation: 1, attempts: 1, maxSeconds: 1800 });
    // A held lease is not claimed twice; the second worker gets nothing.
    expect(await checks.claimNext('worker-2', 90_000)).toBeNull();
    expect(await checks.renew(claim as never, 'worker-1', 90_000)).toBe(true);
    expect(await checks.renew(claim as never, 'worker-2', 90_000)).toBe(false);
    // Retry later: the lease is released and the retry time is in the future.
    expect(await checks.retryLater(claim as never, 'worker-1', 60_000)).toBe(true);
    expect(await checks.claimNext('worker-1', 90_000)).toBeNull();
    await runStatement(
      owner,
      `UPDATE highlight_uploads SET check_retry_at = now() - interval '1 minute' WHERE id = '${first}'`,
    );
    const again = await checks.claimNext('worker-1', 90_000);
    expect(again).toMatchObject({ id: first, generation: 2, attempts: 2 });
    // The first claim's generation can no longer write.
    expect(
      await checks.pass(claim as never, 'worker-1', {
        durationMs: 1,
        width: 1,
        height: 1,
        sha256: 'a'.repeat(64),
      }),
    ).toBe(false);
    expect(
      await checks.pass(again as never, 'worker-1', {
        durationMs: 60_000,
        width: 640,
        height: 360,
        sha256: 'b'.repeat(64),
      }),
    ).toBe(true);
    const ready = await owner.orm.public.HighlightUpload.where({ id: first })
      .first()
      .then((row) => requireRow(row, 'HighlightUpload'));
    expect(ready).toMatchObject({ status: 'READY', sha256: 'b'.repeat(64), checkLeaseOwner: null });
    expect(ready.scannedAt).toBeInstanceOf(Date);
    // A READY row is out of the worker's hands.
    expect(
      await checks.refuse(again as never, 'worker-1', HighlightErrorCode.HIGHLIGHT_UPLOAD_INFECTED),
    ).toBe(false);
    await expect(
      sql(
        `UPDATE highlight_uploads SET status = 'REJECTED', failure_code = 'X' WHERE id = '${first}'`,
      ),
    ).rejects.toThrow(/being checked/u);
    // A refused row carries its code only.
    const second = await queue('user-c');
    const claimed = await checks.claimNext('worker-1', 90_000);
    expect(claimed?.id).toBe(second);
    expect(
      await checks.refuse(
        claimed as never,
        'worker-1',
        HighlightErrorCode.HIGHLIGHT_UPLOAD_INFECTED,
      ),
    ).toBe(true);
    expect(
      await owner.orm.public.HighlightUpload.where({ id: second })
        .first()
        .then((row) => requireRow(row, 'HighlightUpload')),
    ).toMatchObject({
      status: 'REJECTED',
      failureCode: 'HIGHLIGHT_UPLOAD_INFECTED',
      scannedAt: null,
    });
  });

  it('the upload guard: no owner, size, bitmap or limit change, no insert or delete, no state the check never makes', async () => {
    await owner.orm.public.HighlightUpload.where((row) => row.id.isNotNull()).deleteAndCount();
    const id = (
      await owner.orm.public.HighlightUpload.create({
        userId: 'victim',
        extension: 'mp4',
        sizeBytes: 1000n,
        chunkBytes: 4_194_304,
        totalChunks: 1,
        received: new Uint8Array(1),
        status: 'VALIDATING',
        checkMaxSeconds: 1800,
        checkMaxHeight: 1080,
        checkMaxBytes: 4_294_967_296n,
        checkQueuedAt: new Date(),
        checkGeneration: 3,
      })
    ).id;
    for (const column of [
      `user_id = 'thief'`,
      `size_bytes = 1`,
      `extension = 'exe'`,
      `chunk_bytes = 1`,
      `total_chunks = 9`,
      `received = '\\x00'::bytea`,
      `check_max_seconds = 99999`,
      `check_max_height = 99999`,
      `check_max_bytes = 1`,
      `check_queued_at = now()`,
      `created_at = now()`,
    ]) {
      await expect(
        sql(`UPDATE highlight_uploads SET ${column} WHERE id = '${id}'`),
      ).rejects.toThrow(/permission denied/u);
    }
    await expect(sql(`DELETE FROM highlight_uploads WHERE id = '${id}'`)).rejects.toThrow(
      /permission denied/u,
    );
    await expect(
      sql(
        `INSERT INTO highlight_uploads (id, user_id, extension, size_bytes, chunk_bytes, total_chunks, received) VALUES ('x', 'u', 'mp4', 1, 1, 1, '\\x00')`,
      ),
    ).rejects.toThrow(/permission denied/u);
    for (const status of ['UPLOADING', 'CANCELLED', 'EXPIRED', 'CONSUMED']) {
      await expect(
        sql(`UPDATE highlight_uploads SET status = '${status}' WHERE id = '${id}'`),
      ).rejects.toThrow(/state change of the upload check/u);
    }
    await expect(
      sql(`UPDATE highlight_uploads SET check_generation = 2 WHERE id = '${id}'`),
    ).rejects.toThrow(/generation/u);
    // READY only with a scan time, a hash and a length; REJECTED only with a code.
    await expect(
      sql(`UPDATE highlight_uploads SET status = 'READY' WHERE id = '${id}'`),
    ).rejects.toThrow(/READY only with/u);
    await expect(
      sql(
        `UPDATE highlight_uploads SET status = 'READY', sha256 = 'a', duration_ms = 1 WHERE id = '${id}'`,
      ),
    ).rejects.toThrow(/READY only with/u);
    await expect(
      sql(`UPDATE highlight_uploads SET status = 'REJECTED' WHERE id = '${id}'`),
    ).rejects.toThrow(/carries its code/u);
    // Reading is allowed; the API (the owner) is never held back.
    await expect(sql(`SELECT id FROM highlight_uploads WHERE id = '${id}'`)).resolves.toBeDefined();
    await owner.orm.public.HighlightUpload.where({ id }).updateFirst({
      status: 'CANCELLED',
      userId: 'victim',
    });
  });

  // Attack review item 2 (ADR-259 amendment): the worker's READY or REJECTED is bound to a live lease, a real hash,
  // a length and a size within the limits queued with the row, and a scan time of now. Run AS the worker role.
  describe('the upload guard bounds what a verdict may say', () => {
    const leaseUntil = (secondsFromNow: number | null): Date | null =>
      secondsFromNow === null ? null : new Date(Date.now() + secondsFromNow * 1000);
    const queued = async (lease: number | null): Promise<string> => {
      const row = await owner.orm.public.HighlightUpload.create({
        userId: 'victim',
        extension: 'mp4',
        sizeBytes: 1000n,
        chunkBytes: 4_194_304,
        totalChunks: 1,
        received: new Uint8Array(1),
        status: 'VALIDATING',
        checkMaxSeconds: 1800,
        checkMaxHeight: 1080,
        checkMaxBytes: 4_294_967_296n,
        checkQueuedAt: new Date(),
        checkGeneration: 2,
        checkLeaseOwner: lease === null ? null : 'worker-x',
        checkLeaseExpiresAt: leaseUntil(lease),
      });
      return row.id;
    };
    const HASH = 'c'.repeat(64);
    const ready = (id: string, set: string): Promise<unknown> =>
      sql(`UPDATE highlight_uploads SET status = 'READY', ${set} WHERE id = '${id}'`);
    const GOOD = `sha256 = '${HASH}', duration_ms = 60000, width = 1920, height = 1080, scanned_at = timezone('utc', now()), check_lease_owner = NULL, check_lease_expires_at = NULL`;

    it('finishes only an upload it holds an unexpired lease on', async () => {
      await owner.orm.public.HighlightUpload.where((row) => row.id.isNotNull()).deleteAndCount();
      for (const [name, lease] of [
        ['no lease', null],
        ['an expired lease', -30],
      ] as const) {
        const id = await queued(lease);
        await expect(ready(id, GOOD), name).rejects.toThrow(/lease/u);
        await expect(
          sql(
            `UPDATE highlight_uploads SET status = 'REJECTED', failure_code = 'X' WHERE id = '${id}'`,
          ),
          name,
        ).rejects.toThrow(/lease/u);
      }
      const held = await queued(60);
      await expect(ready(held, GOOD)).resolves.toBeDefined();
    });

    it.each([
      [
        'a hash that is not 64 hex characters',
        `sha256 = 'zz', duration_ms = 60000, width = 640, height = 360, scanned_at = timezone('utc', now())`,
      ],
      [
        'an upper-case hash',
        `sha256 = '${'C'.repeat(64)}', duration_ms = 60000, width = 640, height = 360, scanned_at = timezone('utc', now())`,
      ],
      [
        'a negative length',
        `sha256 = '${HASH}', duration_ms = -5, width = 640, height = 360, scanned_at = timezone('utc', now())`,
      ],
      [
        'a zero length',
        `sha256 = '${HASH}', duration_ms = 0, width = 640, height = 360, scanned_at = timezone('utc', now())`,
      ],
      [
        'a length far above the plan limit queued with the row',
        `sha256 = '${HASH}', duration_ms = 99999999, width = 640, height = 360, scanned_at = timezone('utc', now())`,
      ],
      [
        'a picture taller than the limit queued with the row',
        `sha256 = '${HASH}', duration_ms = 60000, width = 640, height = 99999999, scanned_at = timezone('utc', now())`,
      ],
      [
        'a negative width',
        `sha256 = '${HASH}', duration_ms = 60000, width = -1, height = 360, scanned_at = timezone('utc', now())`,
      ],
      [
        'no picture size',
        `sha256 = '${HASH}', duration_ms = 60000, scanned_at = timezone('utc', now())`,
      ],
      [
        'a scan time in 1970',
        `sha256 = '${HASH}', duration_ms = 60000, width = 640, height = 360, scanned_at = '1970-01-01'`,
      ],
      [
        'a scan time in the future',
        `sha256 = '${HASH}', duration_ms = 60000, width = 640, height = 360, scanned_at = timezone('utc', now()) + interval '1 hour'`,
      ],
    ])('refuses READY with %s', async (_name, set) => {
      await owner.orm.public.HighlightUpload.where((row) => row.id.isNotNull()).deleteAndCount();
      const id = await queued(60);
      await expect(ready(id, set)).rejects.toThrow(/42501|READY|lease|upload/u);
      expect(
        await owner.orm.public.HighlightUpload.where({ id })
          .first()
          .then((row) => requireRow(row, 'HighlightUpload')),
      ).toMatchObject({
        status: 'VALIDATING',
      });
    });

    it('cannot approve every queued upload of every user in one statement', async () => {
      await owner.orm.public.HighlightUpload.where((row) => row.id.isNotNull()).deleteAndCount();
      await queued(null);
      await queued(-60);
      await queued(60);
      await expect(
        sql(
          `UPDATE highlight_uploads SET status = 'READY', sha256 = repeat('0', 64), duration_ms = 1, scanned_at = now() WHERE status = 'VALIDATING'`,
        ),
      ).rejects.toThrow(/42501|lease|READY/u);
      expect(
        await owner.orm.public.HighlightUpload.where({ status: 'READY' })
          .aggregate((agg) => ({ total: agg.count() }))
          .then((counted) => counted.total),
      ).toBe(0);
    });

    // Independent review RV-L, item 1: the lease columns are the worker's to write (it claims and renews), so the
    // lease rule must not be satisfiable by writing the lease first. A lease is only CLAIMED (generation + 1, on a row
    // nobody holds and whose retry is due), RENEWED (same generation and owner, still held, a short extension) or
    // RELEASED (both columns NULL, only while held); a verdict is a release; a statement changes one row.
    const set = (id: string, assignments: string): Promise<unknown> =>
      sql(`UPDATE highlight_uploads SET ${assignments} WHERE id = '${id}'`);
    const NOW = "timezone('utc', now())";
    const CLAIM = `check_lease_owner = 'me', check_lease_expires_at = ${NOW} + interval '90 seconds', check_generation = check_generation + 1`;

    it('cannot write its own lease on an expired row and then approve it (the reviewer repro)', async () => {
      await owner.orm.public.HighlightUpload.where((row) => row.id.isNotNull()).deleteAndCount();
      const id = await queued(-3600);
      await expect(
        set(id, `check_lease_owner = 'me', check_lease_expires_at = ${NOW} + interval '1 hour'`),
      ).rejects.toThrow(/lease/u);
      await expect(ready(id, GOOD)).rejects.toThrow(/lease/u);
      expect(
        await owner.orm.public.HighlightUpload.where({ id })
          .first()
          .then((row) => requireRow(row, 'HighlightUpload')),
      ).toMatchObject({
        status: 'VALIDATING',
      });
    });

    it('claims only a row nobody holds, with the generation moved up by one and a short lease', async () => {
      await owner.orm.public.HighlightUpload.where((row) => row.id.isNotNull()).deleteAndCount();
      const held = await queued(60);
      await expect(set(held, CLAIM)).rejects.toThrow(/claims only/u);
      const free = await queued(-60);
      for (const bad of [
        `check_lease_owner = 'me', check_lease_expires_at = ${NOW} + interval '90 seconds'`,
        `check_lease_owner = 'me', check_lease_expires_at = ${NOW} + interval '90 seconds', check_generation = check_generation + 2`,
        `check_lease_owner = 'me', check_lease_expires_at = ${NOW} + interval '1 day', check_generation = check_generation + 1`,
      ]) {
        await expect(set(free, bad), bad).rejects.toThrow(/lease/u);
      }
      await expect(set(free, CLAIM)).resolves.toBeDefined();
    });

    it('waits for a retry that is not due: a claim before check_retry_at is refused', async () => {
      await owner.orm.public.HighlightUpload.where((row) => row.id.isNotNull()).deleteAndCount();
      const id = await queued(null);
      await runStatement(
        owner,
        `UPDATE highlight_uploads SET check_retry_at = timezone('utc', now()) + interval '5 minutes' WHERE id = '${id}'`,
      );
      await expect(set(id, CLAIM)).rejects.toThrow(/claims only/u);
    });

    it('renews a lease it still holds by a short step, never an expired one and never by hours', async () => {
      await owner.orm.public.HighlightUpload.where((row) => row.id.isNotNull()).deleteAndCount();
      const held = await queued(60);
      await expect(
        set(held, `check_lease_expires_at = ${NOW} + interval '90 seconds'`),
      ).resolves.toBeDefined();
      await expect(
        set(held, `check_lease_expires_at = ${NOW} + interval '5 hours'`),
      ).rejects.toThrow(/lease/u);
      await expect(set(held, `check_lease_owner = 'someone-else'`)).rejects.toThrow(/lease/u);
      const expired = await queued(-60);
      await expect(
        set(expired, `check_lease_expires_at = ${NOW} + interval '90 seconds'`),
      ).rejects.toThrow(/lease/u);
    });

    it('releases a lease only while it is held, with both columns cleared', async () => {
      await owner.orm.public.HighlightUpload.where((row) => row.id.isNotNull()).deleteAndCount();
      const held = await queued(60);
      const expired = await queued(-60);
      await expect(
        set(expired, 'check_lease_owner = NULL, check_lease_expires_at = NULL'),
      ).rejects.toThrow(/lease/u);
      await expect(set(held, 'check_lease_owner = NULL')).rejects.toThrow(/lease/u);
      await expect(
        set(held, 'check_lease_owner = NULL, check_lease_expires_at = NULL'),
      ).resolves.toBeDefined();
    });

    it('a verdict is a release: READY or REJECTED that keeps or writes a lease is refused', async () => {
      await owner.orm.public.HighlightUpload.where((row) => row.id.isNotNull()).deleteAndCount();
      const id = await queued(60);
      await expect(
        ready(
          id,
          `sha256 = '${HASH}', duration_ms = 60000, width = 1920, height = 1080, scanned_at = ${NOW}, check_lease_expires_at = ${NOW} + interval '1 hour'`,
        ),
      ).rejects.toThrow(/lease/u);
      await expect(
        ready(
          id,
          `sha256 = '${HASH}', duration_ms = 60000, width = 1920, height = 1080, scanned_at = ${NOW}`,
        ),
      ).rejects.toThrow(/lease/u);
      await expect(set(id, "status = 'REJECTED', failure_code = 'X'")).rejects.toThrow(/lease/u);
      await expect(
        set(
          id,
          "status = 'REJECTED', failure_code = 'X', check_lease_owner = NULL, check_lease_expires_at = NULL",
        ),
      ).resolves.toBeDefined();
    });

    it('changes one upload per statement: a mass touch of queued rows is refused whatever it sets', async () => {
      await owner.orm.public.HighlightUpload.where((row) => row.id.isNotNull()).deleteAndCount();
      await queued(60);
      await queued(60);
      await expect(
        sql("UPDATE highlight_uploads SET updated_at = now() WHERE status = 'VALIDATING'"),
      ).rejects.toThrow(/one upload at a time/u);
      await expect(
        sql(
          "UPDATE highlight_uploads SET status = 'REJECTED', failure_code = 'X', check_lease_owner = NULL, check_lease_expires_at = NULL WHERE status = 'VALIDATING'",
        ),
      ).rejects.toThrow(/one upload at a time/u);
      expect(
        await owner.orm.public.HighlightUpload.where({ status: 'VALIDATING' })
          .aggregate((agg) => ({ total: agg.count() }))
          .then((counted) => counted.total),
      ).toBe(2);
      // The owner (the API) is never held to this: its sweeper changes many rows.
      await expect(
        runStatement(
          owner,
          "UPDATE highlight_uploads SET updated_at = now() WHERE status = 'VALIDATING'",
        ),
      ).resolves.toBe(2);
    });
  });
});
