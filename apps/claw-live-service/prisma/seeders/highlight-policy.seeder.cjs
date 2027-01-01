// Seeds the default Highlight Studio policy (version 1, owner and lead decisions 2026-11-29).
//
// Idempotent: it inserts version 1 ONLY when highlight_policy_versions has no rows at all, so an
// administrator's later versions (and a deliberately deactivated state) are never overwritten.
// The feature is seeded OFF (`featureEnabled: false`): an administrator turns it on.
// `activeKey = 'active'` is the emulated partial unique index that marks the one live version.
//
// Run by `npm run seed` (live-policy.seeder.cjs calls it, so the dev entrypoint and
// `prisma db seed` in production seed both policies).

const ACTIVE_KEY = 'active';
const SEED_NOTE = 'seed v1 (owner and lead decisions 2026-11-29): feature off';
// PostgreSQL's SQLSTATE for a unique violation.
const UNIQUE_VIOLATION = '23505';

const GIB = 1024 * 1024 * 1024;

// Integer micro-USD. Model use (HIGHLIGHT_MODELS) is token-priced on top.
const PRICE_PER_SOURCE_MINUTE_MICRO_USD = 12_000;
const PRICE_PER_RENDITION_MICRO_USD = 30_000;

const JOBS_PER_DAY = 3;
const MAX_STORED_BYTES = 10 * GIB;

/**
 * One priced plan row. `jobsPerMonth: null` means no monthly limit.
 * @param {number | null} jobsPerMonth
 * @param {number} sourceMinutes
 * @param {number} maxClips
 * @param {number} maxOutputHeight
 * @param {number} concurrentJobs
 */
function paidPlan(jobsPerMonth, sourceMinutes, maxClips, maxOutputHeight, concurrentJobs) {
  return {
    enabled: true,
    jobsPerMonth,
    jobsPerDay: JOBS_PER_DAY,
    concurrentJobs,
    maxSourceSeconds: sourceMinutes * 60,
    maxClips,
    maxOutputHeight,
    priceMicroUsdPerSourceMinute: PRICE_PER_SOURCE_MINUTE_MICRO_USD,
    priceMicroUsdPerRendition: PRICE_PER_RENDITION_MICRO_USD,
    maxStoredBytes: MAX_STORED_BYTES,
  };
}

/** The Free plan is the only plan with a zero price: the platform pays and these limits cap it. */
const FREE_PLAN = {
  ...paidPlan(10, 30, 3, 720, 1),
  priceMicroUsdPerSourceMinute: 0,
  priceMicroUsdPerRendition: 0,
};

const DEFAULT_POLICY_CONFIG = {
  featureEnabled: false,
  killSwitch: false,
  // YouTube uploads stay off until an administrator configures a Google OAuth app.
  uploadsEnabled: false,
  deniedPlatforms: [],
  plans: {
    // Jobs a month and longest video (owner decision 2026-12-02, ADR-256): Free 10 and 30 min, Starter
    // 20 and 60, Plus 40 and 75, Pro 80 and 120, Team 150 and 240, Scale 300 and 240; a trial gets
    // Free's two numbers. An existing install gets the same numbers from the migration
    // 20261202110000_highlight_plan_limits, which must stay in step with this table.
    free: FREE_PLAN,
    starter: paidPlan(20, 60, 5, 720, 1),
    trial: paidPlan(10, 30, 5, 720, 1),
    plus: paidPlan(40, 75, 10, 720, 1),
    pro: paidPlan(80, 120, 20, 1080, 1),
    team: paidPlan(150, 240, 30, 1080, 2),
    scale: paidPlan(300, 240, 30, 1080, 2),
    unlimited: paidPlan(null, 240, 30, 1080, 2),
    // Staff accounts sit on the 'admin' plan; without this row they would fall to defaultPlan.
    admin: paidPlan(null, 240, 30, 1080, 2),
  },
  // A plan slug with no row is refused (fail closed). 3 h and 30 clips are the defaults an
  // administrator starts from; the code ceilings are 6 h and 50 clips.
  defaultPlan: { ...paidPlan(0, 180, 30, 1080, 1), enabled: false },

  minClipMs: 15_000,
  maxClipMs: 180_000,
  defaultClipMinMs: 20_000,
  defaultClipMaxMs: 60_000,

  defaultApprovedMaxMicroUsd: 50_000_000,
  maxApprovedMaxMicroUsd: 100_000_000,
  platformDailyBudgetMicroUsd: 20_000_000,

  minPickedModels: 3,
  maxPickedModels: 5,
  // No pick has to see images (owner decision 2026-12-01). An administrator may raise it.
  minVisionModels: 0,
  minJudgeModels: 2,

  maxActiveJobs: 2,
  workerSlots: 1,
  // The highlight-worker container has 2 CPUs and 3 GiB (00-lead-decisions): more threads per
  // ffmpeg oversubscribe the quota and push x264 memory toward the limit. Raise it with the CPU limit.
  ffmpegThreads: 2,
  maxSourceHeight: 1080,
  maxSourceBytes: 8 * GIB,
  diskBudgetBytes: 100 * GIB,
  minFreeDiskBytes: 20 * GIB,
  sourceRetentionHours: 24,
  clipRetentionDays: 7,
  jobRetentionDays: 90,
  jobMaxRunHours: 24,

  youtubeDailyInsertCap: 100,
  userDailyUploadCap: 10,

  platformModelChains: {
    vision: [{ connector: 'GEMINI', model: 'gemini-3.1-flash-lite', style: 'OPENAI_COMPAT' }],
    text: [
      { connector: 'OLLAMA', model: 'gemma4:31b', style: 'OLLAMA' },
      { connector: 'GEMINI', model: 'gemini-3.1-flash-lite', style: 'OPENAI_COMPAT' },
    ],
  },
};

/** @param {any} prisma */
async function run(prisma) {
  const versions = prisma.orm.public.HighlightPolicyVersion;
  const { total: existing } = await versions.aggregate((agg) => ({ total: agg.count() }));
  if (existing > 0) return { inserted: false, reason: 'highlight policy rows already exist' };
  try {
    await versions.create({
      version: 1,
      activeKey: ACTIVE_KEY,
      config: DEFAULT_POLICY_CONFIG,
      note: SEED_NOTE,
    });
  } catch (error) {
    // Another replica seeded between the count and the insert: version is unique.
    if (error && error.sqlState === UNIQUE_VIOLATION) {
      return { inserted: false, reason: 'highlight policy was seeded by another process' };
    }
    throw error;
  }
  return { inserted: true, reason: 'seeded highlight policy version 1 (feature off)' };
}

module.exports = { run, DEFAULT_POLICY_CONFIG, ACTIVE_KEY, SEED_NOTE };
