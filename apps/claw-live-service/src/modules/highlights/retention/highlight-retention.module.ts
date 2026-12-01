import { Global, Module } from '@nestjs/common';

import { HIGHLIGHT_DATA_ROOT } from '../contracts/constants/highlight-storage.constants';
import {
  HIGHLIGHT_DELETION_PORT,
  HIGHLIGHT_USER_PURGE_PORT,
} from '../contracts/constants/highlight-tokens.constants';
import { HighlightVolumeAdapter } from './adapters/highlight-volume.adapter';
import {
  HIGHLIGHT_SWEEP_LOCK,
  HIGHLIGHT_VOLUME_ROOT,
} from './constants/highlight-retention.constants';
import { HighlightPurgeRepository } from './repositories/highlight-purge.repository';
import { HighlightResultWipeRepository } from './repositories/highlight-result-wipe.repository';
import { HighlightSweepRepository } from './repositories/highlight-sweep.repository';
import { HighlightDirectorySweepService } from './services/highlight-directory-sweep.service';
import { HighlightJobPurgeService } from './services/highlight-job-purge.service';
import { HighlightRedisSweepLockService } from './services/highlight-redis-sweep-lock.service';
import { HighlightResultWipeService } from './services/highlight-result-wipe.service';
import { HighlightRowSweeperService } from './services/highlight-row-sweeper.service';
import { HighlightSweepRunnerService } from './services/highlight-sweep-runner.service';
import { HighlightUserPurgeService } from './services/highlight-user-purge.service';
import { HighlightWorkSweeperService } from './services/highlight-work-sweeper.service';

/**
 * Deletion and retention. Provides and exports HIGHLIGHT_DELETION_PORT (the engine calls it for a
 * DELETING job) and HIGHLIGHT_USER_PURGE_PORT; @Global, so no other module imports it.
 *
 * `user.deleted`: this module does NOT subscribe. Live's DeletionService is the one subscriber of
 * live-service (every subscriber of a pattern shares one RabbitMQ queue, so a second would receive
 * about half of the events) and calls `HighlightUserPurgePort.purgeUser` after its own deletion.
 *
 * Sweepers: the result wipe (every 30 s, ADR-249) and the row and clip-volume sweeper run for
 * LIVE_ROLE api and all (currentRoleRunsHighlightPublishing); the work-volume sweeper runs for
 * highlight-worker and all (currentRoleRunsHighlightEngine), because the work directory exists only
 * on the worker.
 */
@Global()
@Module({
  providers: [
    { provide: HIGHLIGHT_VOLUME_ROOT, useValue: HIGHLIGHT_DATA_ROOT },
    HighlightVolumeAdapter,
    HighlightPurgeRepository,
    HighlightResultWipeRepository,
    HighlightResultWipeService,
    HighlightSweepRepository,
    HighlightDirectorySweepService,
    HighlightJobPurgeService,
    HighlightRowSweeperService,
    HighlightSweepRunnerService,
    HighlightRedisSweepLockService,
    { provide: HIGHLIGHT_SWEEP_LOCK, useExisting: HighlightRedisSweepLockService },
    HighlightUserPurgeService,
    HighlightWorkSweeperService,
    { provide: HIGHLIGHT_DELETION_PORT, useExisting: HighlightJobPurgeService },
    { provide: HIGHLIGHT_USER_PURGE_PORT, useExisting: HighlightUserPurgeService },
  ],
  exports: [HIGHLIGHT_DELETION_PORT, HIGHLIGHT_USER_PURGE_PORT],
})
export class HighlightRetentionModule {}
