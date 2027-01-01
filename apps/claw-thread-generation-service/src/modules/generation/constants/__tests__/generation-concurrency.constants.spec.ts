import contract from '../../../../../prisma/contract.prisma?raw';
import baseline from '../../../../../prisma/migrations/app/20261231T1348_baseline/migration.ts?raw';
import { threadGenerationSettingsRegistry } from '../../../tunable-settings/settings/thread-generation.settings';
import {
  BUDGET_CLOSE_BASE_DELAY_MS,
  BUDGET_CLOSE_MAX_ATTEMPTS,
  BUDGET_CLOSE_MAX_DELAY_MS,
  budgetCloseDelayMs,
  GENERATION_LEASE_MS,
  GENERATION_OWNER_CAP_CEILING,
  GENERATION_QUEUE_MAX_AGE_MS,
  GENERATION_REPLICA_CONCURRENCY,
  GENERATION_STALE_GRACE_MS,
  GENERATION_WORKER_SLOT_COUNT,
  GENERATION_WORKER_SLOT_IDS,
} from '../generation.constants';

describe('generation concurrency numbers', () => {
  it('keeps per-replica concurrency in the 2 to 8 range and the owner cap below the slots', () => {
    expect(GENERATION_REPLICA_CONCURRENCY).toBeGreaterThanOrEqual(2);
    expect(GENERATION_REPLICA_CONCURRENCY).toBeLessThanOrEqual(8);
    const cap = threadGenerationSettingsRegistry.settings.ownerMaxRunning;
    expect(cap.default).toBeGreaterThanOrEqual(1);
    // The highest value an admin can set, not only the default, must stay below the slots and the prefetch.
    expect(cap.max).toBeLessThan(GENERATION_WORKER_SLOT_COUNT);
    expect(cap.max).toBeLessThan(GENERATION_REPLICA_CONCURRENCY);
    expect(cap.default).toBeLessThan(GENERATION_REPLICA_CONCURRENCY);
  });

  it('caps one owner at half a replica, so a setting never exceeds what the prefetch supports', () => {
    expect(GENERATION_OWNER_CAP_CEILING).toBe(Math.floor(GENERATION_REPLICA_CONCURRENCY / 2));
    expect(GENERATION_OWNER_CAP_CEILING).toBeLessThan(GENERATION_REPLICA_CONCURRENCY);
    // The setting's own maximum is never above the ceiling, so the ceiling never silently lowers an allowed value.
    expect(threadGenerationSettingsRegistry.settings.ownerMaxRunning.max).toBeLessThanOrEqual(
      GENERATION_OWNER_CAP_CEILING,
    );
  });

  it('has a distinct worker slot for every job that may run, at least two replicas wide', () => {
    expect(new Set(GENERATION_WORKER_SLOT_IDS).size).toBe(GENERATION_WORKER_SLOT_COUNT);
    expect(GENERATION_WORKER_SLOT_COUNT).toBeGreaterThanOrEqual(GENERATION_REPLICA_CONCURRENCY * 2);
  });

  it('seeds every slot id in a migration, idempotently', () => {
    for (const slotId of GENERATION_WORKER_SLOT_IDS) {
      expect(baseline).toContain(`'${slotId}', NULL, NULL, NULL, NULL) ON CONFLICT DO NOTHING`);
    }
  });

  it('keeps the retry bookkeeping columns and their sweep index', () => {
    expect(baseline).toMatch(
      /col\('budget_close_attempts', 'int4', \{\s+notNull: true,\s+default: lit\(0\),/u,
    );
    expect(baseline).toMatch(/col\('budget_close_next_at', 'timestamp\(3\)'/u);
    expect(baseline).toContain('thread_generation_jobs_budget_close_sweep_idx');
    expect(contract).toContain('@map("budget_close_attempts")');
    expect(contract).toContain('@map("budget_close_next_at")');
  });

  it('bounds the budget close retries to about half an hour of back-off', () => {
    let total = 0;
    for (let failure = 1; failure < BUDGET_CLOSE_MAX_ATTEMPTS; failure += 1) {
      total += budgetCloseDelayMs(failure);
    }
    expect(budgetCloseDelayMs(1)).toBe(BUDGET_CLOSE_BASE_DELAY_MS);
    expect(budgetCloseDelayMs(1_000)).toBe(BUDGET_CLOSE_MAX_DELAY_MS);
    expect(total).toBeLessThanOrEqual(35 * 60_000);
  });

  it('waits longer than a lease before treating a job as abandoned or expired', () => {
    expect(GENERATION_STALE_GRACE_MS).toBeGreaterThan(GENERATION_LEASE_MS);
    expect(GENERATION_QUEUE_MAX_AGE_MS).toBeGreaterThan(60 * 60_000);
  });
});
