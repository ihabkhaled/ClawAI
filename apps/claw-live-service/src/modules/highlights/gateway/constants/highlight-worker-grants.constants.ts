import { HIGHLIGHT_WORKER_DB_ROLE } from '../../../../common/constants/highlight-worker-access.constants';

/**
 * What the restricted role may do in `claw_live`. Everything not listed is refused by Postgres:
 * every Live table, the money tables (charges, spend reservations, recorded model calls), rights,
 * YouTube accounts and their sealed tokens, and every change to who a job belongs to, which models
 * it picked, what it costs or what it may spend. The policy is read only.
 */

/** `[table, privileges]`. */
export const HIGHLIGHT_WORKER_TABLE_GRANTS: ReadonlyArray<readonly [string, string]> = [
  ['highlight_jobs', 'SELECT, DELETE'],
  ['highlight_job_models', 'SELECT'],
  ['highlight_policy_versions', 'SELECT'],
  ['highlight_stage_runs', 'SELECT, INSERT, UPDATE'],
  ['highlight_work_units', 'SELECT, INSERT, UPDATE'],
  ['highlight_assets', 'SELECT, INSERT, UPDATE'],
  ['highlight_signal_buckets', 'SELECT, INSERT, UPDATE'],
  ['highlight_transcript_segments', 'SELECT, INSERT, UPDATE, DELETE'],
  ['highlight_observations', 'SELECT, INSERT, DELETE'],
  ['highlight_research_notes', 'SELECT, INSERT, DELETE'],
  ['highlight_candidates', 'SELECT, INSERT, UPDATE'],
  ['highlight_votes', 'SELECT, INSERT, UPDATE'],
  ['highlight_clips', 'SELECT, INSERT, UPDATE'],
  ['highlight_renditions', 'SELECT, INSERT, UPDATE'],
  ['highlight_tombstones', 'SELECT, INSERT'],
  // The speech-to-text cost is written in the unit's own commit; a trigger narrows what it may say.
  ['highlight_provider_costs', 'SELECT, INSERT'],
];

/** The only job columns the engine writes: its lease, progress, state and its own artifacts. */
export const HIGHLIGHT_WORKER_JOB_COLUMNS: readonly string[] = [
  'status',
  'current_stage',
  'progress_percent',
  'lease_owner',
  'lease_expires_at',
  'generation',
  'stale_claims',
  'resume_at',
  'pause_reason',
  'failure_code',
  'started_at',
  'finished_at',
  'source_expires_at',
  'clips_expire_at',
  'finished_event_pending_at',
  'reserved_disk_bytes',
  'context_brief',
  'updated_at',
];

/** The purge's upsert names only the key in its conflict arm. */
export const HIGHLIGHT_WORKER_TOMBSTONE_COLUMNS: readonly string[] = ['job_id'];

/**
 * Column grants cannot say which state changes are the engine's. These do: the worker can never
 * start a job that ended, resume a paused one, undo a cancel, delete a job nobody asked to delete,
 * move a fencing token back, invent a tombstone, or add a platform cost other than speech.
 */
export const HIGHLIGHT_WORKER_GUARD_STATEMENTS: readonly string[] = [
  `CREATE OR REPLACE FUNCTION highlight_worker_job_guard() RETURNS trigger LANGUAGE plpgsql AS $guard$
BEGIN
  IF current_user <> '${HIGHLIGHT_WORKER_DB_ROLE}' THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF OLD.status::text <> 'DELETING' THEN
      RAISE EXCEPTION 'the highlight worker deletes only a job being deleted' USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;
  IF NEW.generation < OLD.generation THEN
    RAISE EXCEPTION 'the highlight worker never moves a lease generation back' USING ERRCODE = '42501';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
    (OLD.status::text = 'QUEUED' AND NEW.status::text IN ('RUNNING', 'FAILED'))
    OR (OLD.status::text = 'RUNNING' AND NEW.status::text IN ('PAUSED_CREDITS', 'FAILED', 'COMPLETED', 'COMPLETED_PARTIAL'))
    OR (OLD.status::text = 'PAUSED_CREDITS' AND NEW.status::text = 'FAILED')
    OR (OLD.status::text = 'CANCELLING' AND NEW.status::text = 'CANCELLED')
  ) THEN
    RAISE EXCEPTION 'not a state change of the highlight engine' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$guard$`,
  'DROP TRIGGER IF EXISTS highlight_worker_job_guard ON highlight_jobs',
  'CREATE TRIGGER highlight_worker_job_guard BEFORE UPDATE OR DELETE ON highlight_jobs FOR EACH ROW EXECUTE FUNCTION highlight_worker_job_guard()',
  `CREATE OR REPLACE FUNCTION highlight_worker_tombstone_guard() RETURNS trigger LANGUAGE plpgsql AS $guard$
BEGIN
  IF current_user = '${HIGHLIGHT_WORKER_DB_ROLE}' AND NOT EXISTS (
    SELECT 1 FROM highlight_jobs
     WHERE id = NEW.job_id AND user_id = NEW.user_id AND status::text = 'DELETING'
  ) THEN
    RAISE EXCEPTION 'the highlight worker writes a tombstone only for a job being deleted' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$guard$`,
  'DROP TRIGGER IF EXISTS highlight_worker_tombstone_guard ON highlight_tombstones',
  'CREATE TRIGGER highlight_worker_tombstone_guard BEFORE INSERT ON highlight_tombstones FOR EACH ROW EXECUTE FUNCTION highlight_worker_tombstone_guard()',
  `CREATE OR REPLACE FUNCTION highlight_worker_cost_guard() RETURNS trigger LANGUAGE plpgsql AS $guard$
BEGIN
  IF current_user = '${HIGHLIGHT_WORKER_DB_ROLE}' AND (
    NEW.stage IS DISTINCT FROM 'TRANSCRIBE' OR NEW.cost_micro_usd < 0
    OR NEW.absorbed_user_id IS NOT NULL OR NEW.unusable_reply
  ) THEN
    RAISE EXCEPTION 'the highlight worker records only a speech cost, never a negative one' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$guard$`,
  'DROP TRIGGER IF EXISTS highlight_worker_cost_guard ON highlight_provider_costs',
  'CREATE TRIGGER highlight_worker_cost_guard BEFORE INSERT ON highlight_provider_costs FOR EACH ROW EXECUTE FUNCTION highlight_worker_cost_guard()',
];

/** One replica at a time writes the role (released at commit). */
export const HIGHLIGHT_WORKER_ROLE_LOCK_KEY = 'claw:highlight:worker-role';
export const HIGHLIGHT_WORKER_ROLE_CONNECTION_LIMIT = 20;
export const HIGHLIGHT_WORKER_ROLE_ATTEMPTS = 5;
export const HIGHLIGHT_WORKER_ROLE_RETRY_MS = 3_000;
export const HIGHLIGHT_WORKER_ROLE_TIMEOUT_MS = 30_000;
export const HIGHLIGHT_SCRAM_ITERATIONS = 4_096;
export const HIGHLIGHT_SCRAM_SALT_BYTES = 16;
export const HIGHLIGHT_SCRAM_KEY_BYTES = 32;
/** Everything a SCRAM verifier may contain, so it is safe inside the quoted SQL literal. */
export const HIGHLIGHT_SCRAM_VERIFIER_PATTERN =
  /^SCRAM-SHA-256\$\d+:[\d+/=A-Za-z]+\$[\d+/=A-Za-z]+:[\d+/=A-Za-z]+$/u;
