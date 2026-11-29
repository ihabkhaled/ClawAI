import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import {
  type HighlightClipUpdatedData,
  HighlightEventType,
  type HighlightJobStatusData,
} from '@claw/shared-types';

import { HIGHLIGHT_EVENT_PORT } from '../../contracts/constants/highlight-tokens.constants';
import type { EventPort } from '../../contracts/ports/highlight-event.port';
import type { HighlightEventDraft } from '../../contracts/types/highlight-event.types';

/**
 * Stream frames for what the control routes change. Best effort: the database is the truth and the
 * stream's first frame and polling both read it.
 */
@Injectable()
export class HighlightLiveUpdatesService {
  private readonly logger = new Logger(HighlightLiveUpdatesService.name);

  constructor(@Optional() @Inject(HIGHLIGHT_EVENT_PORT) private readonly events?: EventPort) {}

  jobStatus(jobId: string, data: HighlightJobStatusData): Promise<void> {
    return this.publish(jobId, { type: HighlightEventType.JOB_STATUS, data });
  }

  clipUpdated(jobId: string, data: HighlightClipUpdatedData): Promise<void> {
    return this.publish(jobId, { type: HighlightEventType.CLIP_UPDATED, data });
  }

  private async publish(jobId: string, event: HighlightEventDraft): Promise<void> {
    try {
      await this.events?.publish(jobId, event);
    } catch {
      this.logger.warn(`stream frame ${event.type} for job ${jobId} was not published`);
    }
  }
}
