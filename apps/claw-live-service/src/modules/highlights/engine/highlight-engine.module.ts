import { Global, Module } from '@nestjs/common';

import {
  HIGHLIGHT_ENGINE_HEALTH_PORT,
  HIGHLIGHT_FENCED_WRITER,
  HIGHLIGHT_LEASE_BOARD,
  HIGHLIGHT_STAGE_REGISTRY,
} from '../contracts/constants/highlight-tokens.constants';
import {
  HIGHLIGHT_DEFAULT_ENGINE_TIMINGS,
  HIGHLIGHT_ENGINE_TIMINGS,
  HIGHLIGHT_HEARTBEAT_FILE,
  HIGHLIGHT_HEARTBEAT_FILE_PATH,
} from './constants/highlight-engine-runtime.constants';
import { HighlightJobLifecycleManager } from './managers/highlight-job-lifecycle.manager';
import { HighlightJobRunnerManager } from './managers/highlight-job-runner.manager';
import { HighlightStageManager } from './managers/highlight-stage.manager';
import { HighlightUnitManager } from './managers/highlight-unit.manager';
import { HighlightWaveManager } from './managers/highlight-wave.manager';
import { HighlightJobStateRepository } from './repositories/highlight-job-state.repository';
import { HighlightLeaseRepository } from './repositories/highlight-lease.repository';
import { HighlightEngineHealthService } from './services/highlight-engine-health.service';
import { HighlightEngineNotifierService } from './services/highlight-engine-notifier.service';
import { HighlightEnginePortsService } from './services/highlight-engine-ports.service';
import { HighlightEngineReconcilerService } from './services/highlight-engine-reconciler.service';
import { HighlightFencedWriterService } from './services/highlight-fenced-writer.service';
import { HighlightHeartbeatFileService } from './services/highlight-heartbeat-file.service';
import { HighlightLeaseBoardService } from './services/highlight-lease-board.service';
import { HighlightStageRegistryService } from './services/highlight-stage-registry.service';

/**
 * The job engine: lease claim, heartbeat, reconciler, fenced writer and stage registry
 * (architecture 2.3 and 2.4). It provides and exports HIGHLIGHT_STAGE_REGISTRY,
 * HIGHLIGHT_FENCED_WRITER and HIGHLIGHT_ENGINE_HEALTH_PORT; @Global, so no other module imports
 * it.
 *
 * It needs EventPort (realtime) and, optionally, the policy and deletion ports. Without those two
 * or with a stage nobody registered it stays disabled and `GET /health` says `degraded`; the
 * process still starts. The claim loop and the worker heartbeat start only when
 * `currentRoleRunsHighlightEngine()`. Leases are released in onModuleDestroy.
 */
@Global()
@Module({
  providers: [
    { provide: HIGHLIGHT_ENGINE_TIMINGS, useValue: HIGHLIGHT_DEFAULT_ENGINE_TIMINGS },
    { provide: HIGHLIGHT_HEARTBEAT_FILE_PATH, useValue: HIGHLIGHT_HEARTBEAT_FILE },
    HighlightStageRegistryService,
    { provide: HIGHLIGHT_STAGE_REGISTRY, useExisting: HighlightStageRegistryService },
    HighlightFencedWriterService,
    { provide: HIGHLIGHT_FENCED_WRITER, useExisting: HighlightFencedWriterService },
    HighlightEnginePortsService,
    HighlightEngineHealthService,
    { provide: HIGHLIGHT_ENGINE_HEALTH_PORT, useExisting: HighlightEngineHealthService },
    HighlightLeaseRepository,
    HighlightJobStateRepository,
    HighlightEngineNotifierService,
    HighlightHeartbeatFileService,
    HighlightLeaseBoardService,
    { provide: HIGHLIGHT_LEASE_BOARD, useExisting: HighlightLeaseBoardService },
    HighlightJobLifecycleManager,
    HighlightUnitManager,
    HighlightWaveManager,
    HighlightStageManager,
    HighlightJobRunnerManager,
    HighlightEngineReconcilerService,
  ],
  exports: [
    HIGHLIGHT_STAGE_REGISTRY,
    HIGHLIGHT_FENCED_WRITER,
    HIGHLIGHT_ENGINE_HEALTH_PORT,
    HIGHLIGHT_LEASE_BOARD,
  ],
})
export class HighlightEngineModule {}
