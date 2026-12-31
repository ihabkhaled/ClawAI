import { Injectable } from '@nestjs/common';
import { HighlightErrorCode } from '@claw/shared-types';

import { HighlightPublicationStatus } from '../../../../generated/prisma';
import { HighlightError } from '../../contracts/errors/highlight.error';
import { HIGHLIGHT_STOP_PASSES } from '../constants/highlight-youtube-upload.constants';
import { HighlightPublicationRepository } from '../repositories/highlight-publication.repository';
import type {
  HighlightPublicationStopScope,
  HighlightStoppableRow,
} from '../types/highlight-publication.types';
import {
  highlightEndedPatch,
  isHighlightFinalDispatched,
} from '../utilities/highlight-publication-state.utility';
import { HighlightPublicationEventService } from './highlight-publication-event.service';

/**
 * Stops the pending uploads of a deleted clip or job. The new generation fences off a running
 * uploader. One whose last chunk was already sent ends as OUTCOME_UNKNOWN, never as cancelled:
 * YouTube may have the video. Idempotent.
 */
@Injectable()
export class HighlightPublicationStopService {
  constructor(
    private readonly publications: HighlightPublicationRepository,
    private readonly events: HighlightPublicationEventService,
  ) {}

  async stop(scope: HighlightPublicationStopScope): Promise<void> {
    for (let pass = 0; pass < HIGHLIGHT_STOP_PASSES; pass += 1) {
      const pending = await this.publications.listPending(scope);
      if (pending.length === 0) return;
      for (const row of pending) await this.stopOne(row);
    }
    if ((await this.publications.listPending(scope)).length > 0) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
    }
  }

  private async stopOne(row: HighlightStoppableRow): Promise<void> {
    const patch = isHighlightFinalDispatched(row)
      ? highlightEndedPatch(
          HighlightPublicationStatus.OUTCOME_UNKNOWN,
          HighlightErrorCode.HIGHLIGHT_YOUTUBE_OUTCOME_UNKNOWN,
          new Date(),
        )
      : highlightEndedPatch(HighlightPublicationStatus.CANCELLED, null, new Date());
    const stopped = await this.publications.patchUnchanged(row, {
      ...patch,
      generation: row.generation + 1,
    });
    if (stopped) await this.events.announce(row.id);
  }
}
