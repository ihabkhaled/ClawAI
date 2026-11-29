import {
  HighlightEventType,
  type HighlightJobStatusData,
  type HighlightStageProgressData,
} from '@claw/shared-types';
import { Inject, Injectable, Logger } from '@nestjs/common';

import { HIGHLIGHT_EVENT_PORT } from '../../contracts/constants/highlight-tokens.constants';
import type { EventPort } from '../../contracts/ports/highlight-event.port';
import type { HighlightEventDraft } from '../../contracts/types/highlight-event.types';
import { describeSafeError } from '../utilities/highlight-safe-error.utility';

/**
 * The engine's stream frames, sent after the commit they describe. Never awaited: the Redis
 * client queues commands while Redis is away, and a job must not wait for a viewer's frame.
 */
@Injectable()
export class HighlightEngineNotifierService {
  private readonly logger = new Logger(HighlightEngineNotifierService.name);

  constructor(@Inject(HIGHLIGHT_EVENT_PORT) private readonly events: EventPort) {}

  status(jobId: string, data: HighlightJobStatusData): void {
    this.send(jobId, { type: HighlightEventType.JOB_STATUS, data });
  }

  stage(jobId: string, data: HighlightStageProgressData): void {
    this.send(jobId, { type: HighlightEventType.STAGE_PROGRESS, data });
  }

  private send(jobId: string, draft: HighlightEventDraft): void {
    void this.events.publish(jobId, draft).catch((error: unknown) => {
      this.logger.warn(
        `publish failed jobId=${jobId} type=${draft.type} error=${describeSafeError(error)}`,
      );
    });
  }
}
