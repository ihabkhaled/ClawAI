import { Injectable } from '@nestjs/common';

import { HighlightVolumeAdapter } from '../adapters/highlight-volume.adapter';
import { HIGHLIGHT_SWEEP_ID_CHUNK } from '../constants/highlight-retention.constants';
import { HighlightSweepRepository } from '../repositories/highlight-sweep.repository';
import type {
  HighlightDirectoryFacts,
  HighlightRetentionCutoffs,
} from '../types/highlight-retention.types';
import { highlightChunks } from '../utilities/highlight-chunks.utility';

/**
 * Job directories left on a volume. A directory is removed only on positive knowledge from the
 * database (a tombstone, or an ended job past its source retention): a directory nothing is known
 * about is left alone, so a different layout can never make a sweeper delete live files.
 */
@Injectable()
export class HighlightDirectorySweepService {
  constructor(
    private readonly volume: HighlightVolumeAdapter,
    private readonly repository: HighlightSweepRepository,
  ) {}

  /** Directories of deleted jobs. */
  removeTombstoned(
    area: string,
    cutoffs: HighlightRetentionCutoffs,
    before: Date,
  ): Promise<number> {
    return this.remove(area, cutoffs, before, (facts) => facts.tombstonedIds);
  }

  /** Work directories of deleted jobs and of ended jobs whose source retention is over. */
  removeDeadWork(area: string, cutoffs: HighlightRetentionCutoffs, before: Date): Promise<number> {
    return this.remove(area, cutoffs, before, (facts) => [
      ...facts.tombstonedIds,
      ...facts.sourceExpiredIds,
    ]);
  }

  /** Partial files an older lease generation left in a live job's work directory. */
  async removeStalePartials(
    area: string,
    cutoffs: HighlightRetentionCutoffs,
    before: Date,
  ): Promise<number> {
    let removed = 0;
    const names = await this.volume.listJobDirectories(area, cutoffs.now);
    for (const chunk of highlightChunks(names, HIGHLIGHT_SWEEP_ID_CHUNK)) {
      const facts = await this.repository.directoryFacts(chunk, cutoffs);
      for (const [jobId, generation] of facts.activeGenerations) {
        removed += await this.volume.removeStalePartials(jobId, generation, before);
      }
    }
    return removed;
  }

  private async remove(
    area: string,
    cutoffs: HighlightRetentionCutoffs,
    before: Date,
    dead: (facts: HighlightDirectoryFacts) => readonly string[],
  ): Promise<number> {
    let removed = 0;
    const names = await this.volume.listJobDirectories(area, before);
    for (const chunk of highlightChunks(names, HIGHLIGHT_SWEEP_ID_CHUNK)) {
      const facts = await this.repository.directoryFacts(chunk, cutoffs);
      for (const jobId of new Set(dead(facts))) {
        if (await this.volume.removeJobDirectory(area, jobId)) removed += 1;
      }
    }
    return removed;
  }
}
