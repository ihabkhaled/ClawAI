import type { HighlightStage } from '@claw/shared-types';
import { Injectable } from '@nestjs/common';

import { HIGHLIGHT_STAGE_ORDER } from '../../contracts/constants/highlight-stage.constants';
import type { HighlightStageRegistryPort } from '../../contracts/ports/highlight-stage-registry.port';
import type { HighlightStageHandler } from '../../contracts/types/highlight-stage.types';

/** The stage handlers of this process. Each registers itself in `onModuleInit`. */
@Injectable()
export class HighlightStageRegistryService implements HighlightStageRegistryPort {
  private readonly handlers = new Map<HighlightStage, HighlightStageHandler>();

  register(handler: HighlightStageHandler): void {
    if (this.handlers.has(handler.stage)) {
      throw new Error(`HIGHLIGHT_STAGE_DUPLICATE: ${handler.stage}`);
    }
    this.handlers.set(handler.stage, handler);
  }

  missingStages(): readonly HighlightStage[] {
    return HIGHLIGHT_STAGE_ORDER.filter((stage) => !this.handlers.has(stage));
  }

  /** The handler of `stage`. The engine only runs when no stage is missing. */
  handler(stage: HighlightStage): HighlightStageHandler {
    const handler = this.handlers.get(stage);
    if (handler === undefined) throw new Error(`HIGHLIGHT_STAGE_MISSING: ${stage}`);
    return handler;
  }
}
