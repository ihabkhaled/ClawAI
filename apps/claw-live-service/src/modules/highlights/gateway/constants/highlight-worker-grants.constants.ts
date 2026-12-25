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
  // The isolated upload check (ADR-259) reads its queued row; it writes only the columns below, under a guard.
  ['highlight_uploads', 'SELECT'],
  // The worker is the only one that can reach the upload scanner: it upserts the one health row (ADR-259 amendment).
  ['highlight_scanner_health', 'SELECT, INSERT, UPDATE'],
  // Users' re-cuts (ADR-280): the API queues them; the worker writes only the columns below.
  ['highlight_clip_edits', 'SELECT'],
];

/** The only `highlight_clip_edits` columns the worker writes: its claim and the outcome. Never what was asked. */
export const HIGHLIGHT_WORKER_CLIP_EDIT_COLUMNS: readonly string[] = [
  'status',
  'error_code',
  'active_key',
  'attempts',
  'generation',
  'lease_expires_at',
  'updated_at',
];

/**
 * The only `highlight_uploads` columns the worker's check writes: the verdict and what it measured, and its own
 * lease, fence and retry columns. Never the owner, the size, the extension, the chunk bitmap or the limits the API
 * queued the check with.
 */
export const HIGHLIGHT_WORKER_UPLOAD_COLUMNS: readonly string[] = [
  'status',
  'failure_code',
  'duration_ms',
  'width',
  'height',
  'sha256',
  'scanned_at',
  'check_attempts',
  'check_generation',
  'check_lease_owner',
  'check_lease_expires_at',
  'check_retry_at',
  'updated_at',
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
  'failure_reasons',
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
    OR NEW.platform_record_due IS NOT TRUE OR NEW.platform_recorded_at IS NOT NULL
    OR NEW.platform_record_claimed_until IS NOT NULL OR NEW.platform_record_skip IS NOT NULL
    OR NEW.platform_credit_covered_micro_usd IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'the highlight worker records only a speech cost, never a negative one' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$guard$`,
  `CREATE OR REPLACE FUNCTION highlight_worker_upload_guard() RETURNS trigger LANGUAGE plpgsql AS $guard$
BEGIN
  IF current_user <> '${HIGHLIGHT_WORKER_DB_ROLE}' THEN
    RETURN NEW;
  END IF;
  IF OLD.status::text <> 'VALIDATING' THEN
    RAISE EXCEPTION 'the highlight worker changes only an upload being checked' USING ERRCODE = '42501';
  END IF;
  IF NEW.status::text NOT IN ('VALIDATING', 'READY', 'REJECTED') THEN
    RAISE EXCEPTION 'not a state change of the upload check' USING ERRCODE = '42501';
  END IF;
  IF NEW.check_generation < OLD.check_generation THEN
    RAISE EXCEPTION 'the highlight worker never moves a check generation back' USING ERRCODE = '42501';
  END IF;
  IF NEW.status::text = 'READY' AND (NEW.scanned_at IS NULL OR NEW.sha256 IS NULL OR NEW.duration_ms IS NULL) THEN
    RAISE EXCEPTION 'an upload is READY only with a scan time, a hash and a length' USING ERRCODE = '42501';
  END IF;
  IF NEW.status::text = 'REJECTED' AND NEW.failure_code IS NULL THEN
    RAISE EXCEPTION 'a refused upload carries its code' USING ERRCODE = '42501';
  END IF;
  -- The lease columns are the worker's to write, so a lease is only ever CLAIMED, RENEWED or RELEASED (independent
  -- review RV-L): a claim moves the generation up by one on a row nobody holds whose retry is due and takes a short
  -- lease; a renewal keeps the generation and the owner of a lease still held and moves it a short step; a release
  -- clears both columns of a lease still held. Anything else that writes a lease (the lease of an expired row, a
  -- lease for hours, another owner) is refused, so no lease can be written first and a verdict approved after it.
  IF NEW.check_lease_owner IS DISTINCT FROM OLD.check_lease_owner
     OR NEW.check_lease_expires_at IS DISTINCT FROM OLD.check_lease_expires_at THEN
    IF NEW.check_lease_owner IS NULL AND NEW.check_lease_expires_at IS NULL THEN
      IF OLD.check_lease_expires_at IS NULL OR OLD.check_lease_expires_at <= timezone('utc', now()) THEN
        RAISE EXCEPTION 'the highlight worker releases only a lease it holds' USING ERRCODE = '42501';
      END IF;
    ELSIF NEW.check_generation = OLD.check_generation + 1 THEN
      IF (OLD.check_lease_expires_at IS NOT NULL AND OLD.check_lease_expires_at > timezone('utc', now()))
         OR (OLD.check_retry_at IS NOT NULL AND OLD.check_retry_at > timezone('utc', now()))
         OR NEW.status::text <> 'VALIDATING'
         OR NEW.check_lease_owner IS NULL OR NEW.check_lease_expires_at IS NULL
         OR NEW.check_lease_expires_at > timezone('utc', now()) + interval '10 minutes' THEN
        RAISE EXCEPTION 'the highlight worker claims only an upload nobody holds, for a short lease' USING ERRCODE = '42501';
      END IF;
    ELSIF NEW.check_generation = OLD.check_generation
          AND NEW.check_lease_owner IS NOT DISTINCT FROM OLD.check_lease_owner THEN
      IF OLD.check_lease_expires_at IS NULL OR OLD.check_lease_expires_at <= timezone('utc', now())
         OR NEW.check_lease_expires_at IS NULL OR NEW.status::text <> 'VALIDATING'
         OR NEW.check_lease_expires_at > timezone('utc', now()) + interval '10 minutes' THEN
        RAISE EXCEPTION 'the highlight worker renews only a lease it holds, by a short step' USING ERRCODE = '42501';
      END IF;
    ELSE
      RAISE EXCEPTION 'not a lease change of the upload check' USING ERRCODE = '42501';
    END IF;
  END IF;
  -- A verdict (attack review of ADR-259, item 2): only on an upload the worker holds a live lease on, and it is a
  -- release (the same statement writes no lease); READY only with a real hash, a length and a size within the
  -- limits queued with the row, and a scan time of now.
  IF NEW.status::text IN ('READY', 'REJECTED') AND (
       OLD.check_lease_expires_at IS NULL OR OLD.check_lease_expires_at <= timezone('utc', now())
    OR NEW.check_lease_owner IS NOT NULL OR NEW.check_lease_expires_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'the highlight worker finishes only an upload it holds a lease on, and releases it' USING ERRCODE = '42501';
  END IF;
  IF NEW.status::text = 'READY' AND (
       NEW.sha256 !~ '^[0-9a-f]{64}$'
    OR OLD.check_max_seconds IS NULL OR OLD.check_max_height IS NULL
    OR NEW.duration_ms < 1
    OR NEW.duration_ms > (OLD.check_max_seconds::bigint * 1000 * 101 / 100) + 5000
    OR NEW.width IS NULL OR NEW.height IS NULL OR NEW.width < 1 OR NEW.height < 1
    OR NEW.width > 32768 OR NEW.height > 32768
    OR LEAST(NEW.width, NEW.height) > OLD.check_max_height
  ) THEN
    RAISE EXCEPTION 'a READY upload carries a real hash, a length and a size within its limits' USING ERRCODE = '42501';
  END IF;
  IF NEW.status::text = 'READY' AND (
       NEW.scanned_at < timezone('utc', now()) - interval '60 seconds'
    OR NEW.scanned_at > timezone('utc', now()) + interval '60 seconds'
  ) THEN
    RAISE EXCEPTION 'a READY upload carries a scan time of now' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$guard$`,
  `CREATE OR REPLACE FUNCTION highlight_worker_upload_statement_guard() RETURNS trigger LANGUAGE plpgsql AS $guard$
BEGIN
  IF current_user = '${HIGHLIGHT_WORKER_DB_ROLE}' AND (SELECT count(*) FROM changed_uploads) > 1 THEN
    RAISE EXCEPTION 'the highlight worker changes one upload at a time' USING ERRCODE = '42501';
  END IF;
  RETURN NULL;
END
$guard$`,
  'DROP TRIGGER IF EXISTS highlight_worker_upload_statement_guard ON highlight_uploads',
  'CREATE TRIGGER highlight_worker_upload_statement_guard AFTER UPDATE ON highlight_uploads REFERENCING NEW TABLE AS changed_uploads FOR EACH STATEMENT EXECUTE FUNCTION highlight_worker_upload_statement_guard()',
  'DROP TRIGGER IF EXISTS highlight_worker_upload_guard ON highlight_uploads',
  'CREATE TRIGGER highlight_worker_upload_guard BEFORE UPDATE ON highlight_uploads FOR EACH ROW EXECUTE FUNCTION highlight_worker_upload_guard()',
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
