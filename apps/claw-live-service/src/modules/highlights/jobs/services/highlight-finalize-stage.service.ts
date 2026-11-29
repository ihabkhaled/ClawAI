import { Inject, Injectable, Logger, type OnModuleInit, Optional } from '@nestjs/common';
import { HighlightErrorCode, HighlightStage } from '@claw/shared-types';

import { HIGHLIGHT_SINGLE_UNIT_KEY } from '../../contracts/constants/highlight-stage.constants';
import { HIGHLIGHT_STAGE_REGISTRY } from '../../contracts/constants/highlight-tokens.constants';
import { HIGHLIGHT_FIRST_PHASE } from '../../contracts/constants/highlight-engine.constants';
import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import type { HighlightStageRegistryPort } from '../../contracts/ports/highlight-stage-registry.port';
import type {
  FencedTx,
  HighlightStageHandler,
  StageContext,
  UnitOutcome,
  UnitSpec,
  WorkUnit,
} from '../../contracts/types/highlight-stage.types';
import { HighlightFinalizeRepository } from '../repositories/highlight-finalize.repository';
import { planHighlightFinalize } from '../utilities/highlight-finalize.utility';

/**
 * FINALIZE, the last stage. In the engine's fenced transaction it gives every clip its final
 * status and puts the ready clips first. The engine then ends the job from those statuses (no ready
 * clip: FAILED with NO_CLIPS; fewer than asked: COMPLETED_PARTIAL) and sets
 * `finishedEventPendingAt`; HighlightFinishedPublisherService sends the event and the notification
 * and queues the auto-uploads after that commit, retrying until they are accepted. Nothing is ever
 * padded with a weaker clip.
 */
@Injectable()
export class HighlightFinalizeStageService implements HighlightStageHandler, OnModuleInit {
  readonly stage = HighlightStage.FINALIZE;
  readonly optional = false;
  private readonly logger = new Logger(HighlightFinalizeStageService.name);

  constructor(
    private readonly clips: HighlightFinalizeRepository,
    @Optional()
    @Inject(HIGHLIGHT_STAGE_REGISTRY)
    private readonly registry?: HighlightStageRegistryPort,
  ) {}

  onModuleInit(): void {
    this.registry?.register(this);
  }

  concurrency(): number {
    return 1;
  }

  isApplicable(): boolean {
    return true;
  }

  plan(): Promise<UnitSpec[]> {
    return Promise.resolve([{ unitKey: HIGHLIGHT_SINGLE_UNIT_KEY, phase: HIGHLIGHT_FIRST_PHASE }]);
  }

  /** All the work is the database change, which belongs in `persist`. */
  runUnit(): Promise<UnitOutcome> {
    return Promise.resolve({ kind: HighlightUnitOutcomeKind.DONE, result: {} });
  }

  async persist(
    tx: FencedTx,
    ctx: StageContext,
    _unit: WorkUnit,
    outcome: UnitOutcome,
  ): Promise<void> {
    if (outcome.kind !== HighlightUnitOutcomeKind.DONE) return;
    const jobId = ctx.job.id;
    const plan = planHighlightFinalize(await this.clips.listClips(tx, jobId));
    await this.clips.failUnfinishedRenditions(
      tx,
      jobId,
      HighlightErrorCode.HIGHLIGHT_RENDER_FAILED,
    );
    await this.clips.applyStatuses(tx, plan.statusChanges);
    await this.clips.applyRanks(tx, plan.rankChanges);
    this.logger.log(
      `job ${jobId} finalized: ${String(plan.statusChanges.length)} clip status(es) settled`,
    );
  }
}
