import { type FakeRow, FakeTable } from './highlight-fake-table.fixture';

/** The highlight tables the control routes touch, with the nested rows their `include`s return. */
export class FakeHighlightPrisma {
  readonly highlightPolicyVersion = new FakeTable('policy');
  readonly highlightTombstone = new FakeTable('tombstone');
  readonly highlightRightsAttestation = new FakeTable('attestation');
  readonly highlightYoutubeAccount = new FakeTable('account');
  readonly highlightAsset = new FakeTable('asset', () => ({ deletedAt: null, expiresAt: null }));
  readonly highlightClip = new FakeTable('clip');
  /** Maybe clips (owner decision 8) read the judged candidates and their votes. */
  readonly highlightCandidate = new FakeTable('candidate');
  readonly highlightVote = new FakeTable('vote');
  readonly highlightRendition = new FakeTable('rendition');
  readonly highlightPublication = new FakeTable('publication');
  readonly highlightOauthState = new FakeTable('state');
  readonly highlightYoutubeUserQuotaDay = new FakeTable('userday');
  readonly highlightYoutubeQuotaDay = new FakeTable('day');
  readonly highlightProviderCost = new FakeTable('cost');
  readonly highlightUsageCharge = new FakeTable('charge');
  readonly highlightJobRefund = new FakeTable('refund');
  readonly highlightTokenHold = new FakeTable('hold');
  readonly highlightJobContinue = new FakeTable('continue');
  /** Continuing a failed job (ADR-270 amendment) rewrites these two. */
  readonly highlightStageRun = new FakeTable('stagerun', () => ({
    status: 'PENDING',
    errorCode: null,
    finishedAt: null,
    unitsDone: 0,
  }));
  readonly highlightWorkUnit = new FakeTable('unit', () => ({
    status: 'PENDING',
    attempts: 0,
    nextAttemptAt: null,
    errorCode: null,
  }));
  readonly highlightYoutubeAppConfig = new FakeTable('appconfig');
  readonly highlightTiktokAppConfig = new FakeTable('tiktokconfig');
  readonly highlightJob = new FakeTable('job', () => ({
    // The column's own default (schema.prisma).
    sourceKind: 'LINK',
    status: 'QUEUED',
    currentStage: null,
    progressPercent: 0,
    chargedMicroUsd: 0n,
    pauseReason: null,
    failureCode: null,
    startedAt: null,
    finishedAt: null,
    sourceExpiresAt: null,
    clipsExpireAt: null,
    finishedEventPendingAt: null,
    deleteRequestedAt: null,
    leaseExpiresAt: null,
    leaseOwner: null,
    resultsWipedAt: null,
    staleClaims: 0,
    resumeAt: null,
    generation: 0,
    _count: { clips: 0 },
    stageRuns: [],
    researchNotes: [],
    publications: [],
    // ADR-255: no pick was replaced.
    pickReplacements: [],
  }));

  constructor() {
    const create = this.highlightJob.create;
    // The nested `models: { create: [...] }` of an admission becomes the included rows.
    this.highlightJob.create = async (args): Promise<FakeRow> => {
      const data = { ...args.data };
      const nested = data['models'] as { create: FakeRow[] } | undefined;
      return create({ data: { ...data, models: nested?.create ?? [] } });
    };
    // A created clip reads back with the relations its `include` returns (job, candidate, files).
    const createClip = this.highlightClip.create;
    this.highlightClip.create = async (args): Promise<FakeRow> => {
      const data = { ...args.data };
      const job = this.highlightJob.rows.find((row) => row['id'] === data['jobId']);
      const found = this.highlightCandidate.rows.find((row) => row['id'] === data['candidateId']);
      return createClip({
        data: {
          ...data,
          job,
          renditions: [],
          edits: [],
          candidate: { finalScore: found?.['finalScore'] ?? null, votes: [] },
        },
      });
    };
  }

  $executeRaw = async (): Promise<number> => 1;

  async $transaction(work: unknown): Promise<unknown> {
    return typeof work === 'function'
      ? (work as (tx: this) => Promise<unknown>)(this)
      : Promise.all(work as Promise<unknown>[]);
  }
}
