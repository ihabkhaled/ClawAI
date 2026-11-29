import { Injectable } from '@nestjs/common';

import { currentRoleRunsHighlightEngine } from '../../../../common/utilities/live-role.utility';
import { HighlightEngineState } from '../../contracts/enums/highlight-engine-state.enum';
import type {
  HighlightEngineHealth,
  HighlightEngineHealthPort,
} from '../../contracts/ports/highlight-engine-health.port';
import { HighlightEnginePortsService } from './highlight-engine-ports.service';
import { HighlightStageRegistryService } from './highlight-stage-registry.service';

/**
 * What `GET /health` shows. OFF: this role never runs the engine. DEGRADED: it should, but a
 * stage or a required port is missing, so it claims nothing. Reads memory only.
 */
@Injectable()
export class HighlightEngineHealthService implements HighlightEngineHealthPort {
  constructor(
    private readonly registry: HighlightStageRegistryService,
    private readonly ports: HighlightEnginePortsService,
  ) {}

  health(): HighlightEngineHealth {
    if (!currentRoleRunsHighlightEngine()) {
      return { state: HighlightEngineState.OFF, missingStages: [] };
    }
    const missingStages = this.registry.missingStages();
    const ready = missingStages.length === 0 && this.ports.missing().length === 0;
    return {
      state: ready ? HighlightEngineState.READY : HighlightEngineState.DEGRADED,
      missingStages,
    };
  }
}
