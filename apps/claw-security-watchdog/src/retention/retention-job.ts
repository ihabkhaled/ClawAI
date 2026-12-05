import type {
  OffsiteArchiver,
  RetainedRecord,
  RetentionConfig,
  RetentionRepository,
  WatchdogCollection,
} from './types';

export interface RetentionRunSummary {
  collection: WatchdogCollection;
  archivedCount: number;
  deletedCount: number;
  batches: number;
  failedBatches: number;
}

export interface RetentionJobDeps {
  repositories: RetentionRepository[];
  archiver: OffsiteArchiver;
  config: RetentionConfig;
  /** Injectable clock for deterministic tests. Defaults to `() => new Date()`. */
  now?: () => Date;
  /** Called (never throws) when a batch's archive write fails. */
  onBatchFailed?: (collection: WatchdogCollection, error: unknown) => void;
}

/**
 * Runs one retention pass over every configured repository.
 *
 * For each collection: page through records older than `retentionDays`,
 * archive each page offsite FIRST, and only delete that exact page once the
 * archiver confirms the write (see `OffsiteArchiver` in `types.ts`). A batch
 * whose archive write fails or rejects is skipped entirely — nothing in that
 * batch is deleted — and the job stops paging that collection for this run
 * rather than retrying forever inline; the next scheduled run picks the same
 * records up again, because they were never deleted. This is the
 * "never delete without a confirmed archive write" rule.
 *
 * This function performs no I/O of its own beyond calling the injected
 * `repositories` and `archiver`, so it is unit-testable with fakes instead of
 * a real Mongo connection.
 */
export async function runRetentionJob(deps: RetentionJobDeps): Promise<RetentionRunSummary[]> {
  const now = deps.now ?? (() => new Date());
  const cutoff = new Date(now().getTime() - deps.config.retentionDays * 24 * 60 * 60_000);

  const summaries: RetentionRunSummary[] = [];

  for (const repository of deps.repositories) {
    summaries.push(await runForRepository(repository, cutoff, deps));
  }

  return summaries;
}

async function runForRepository(
  repository: RetentionRepository,
  cutoff: Date,
  deps: RetentionJobDeps,
): Promise<RetentionRunSummary> {
  const summary: RetentionRunSummary = {
    collection: repository.collection,
    archivedCount: 0,
    deletedCount: 0,
    batches: 0,
    failedBatches: 0,
  };

  // Loop until a page comes back empty, or shorter than the batch size
  // (meaning everything currently older than the cutoff has been drained).
  for (;;) {
    const batch = await repository.findOlderThan(cutoff, deps.config.batchSize);
    if (batch.length === 0) break;
    summary.batches += 1;

    const archived = await tryArchive(
      deps.archiver,
      repository.collection,
      batch,
      deps.onBatchFailed,
    );
    if (!archived) {
      summary.failedBatches += 1;
      // Abort THIS collection's pass: do not delete this batch, and do not
      // page further (the same records would just reappear).
      break;
    }

    summary.archivedCount += batch.length;

    // The delete only ever targets the ids that were just confirmed archived.
    await repository.deleteByIds(batch.map((record) => record.id));
    summary.deletedCount += batch.length;

    if (batch.length < deps.config.batchSize) break;
  }

  return summary;
}

async function tryArchive(
  archiver: OffsiteArchiver,
  collection: WatchdogCollection,
  batch: RetainedRecord[],
  onBatchFailed: RetentionJobDeps['onBatchFailed'],
): Promise<boolean> {
  try {
    const result = await archiver.archiveBatch(collection, batch);
    return result.recordCount === batch.length;
  } catch (error) {
    onBatchFailed?.(collection, error);
    return false;
  }
}
