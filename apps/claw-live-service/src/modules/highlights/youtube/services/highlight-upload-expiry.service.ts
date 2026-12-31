import { Injectable } from '@nestjs/common';
import { HighlightErrorCode } from '@claw/shared-types';

import { HighlightPublicationStatus } from '../../../../generated/prisma';
import { toEnumMember } from '../../contracts/utilities/highlight-enum.utility';
import {
  HIGHLIGHT_UPLOAD_QUEUE_EXPIRY_MS,
  HIGHLIGHT_UPLOAD_SWEEP_BATCH,
} from '../constants/highlight-youtube-upload.constants';
import { HighlightPublicationRepository } from '../repositories/highlight-publication.repository';
import { HighlightUploadQueueRepository } from '../repositories/highlight-upload-queue.repository';
import {
  highlightEndedPatch,
  isHighlightFinalDispatched,
} from '../utilities/highlight-publication-state.utility';
import { HighlightPublicationEventService } from './highlight-publication-event.service';

/**
 * No upload waits forever: after seven days in the queue it ends. One whose last chunk was sent
 * ends as OUTCOME_UNKNOWN; any other as FAILED with the reason it was waiting for.
 */
@Injectable()
export class HighlightUploadExpiryService {
  constructor(
    private readonly queue: HighlightUploadQueueRepository,
    private readonly publications: HighlightPublicationRepository,
    private readonly events: HighlightPublicationEventService,
  ) {}

  async run(now: Date): Promise<void> {
    const before = new Date(now.getTime() - HIGHLIGHT_UPLOAD_QUEUE_EXPIRY_MS);
    for (const row of await this.queue.listExpired(before, now, HIGHLIGHT_UPLOAD_SWEEP_BATCH)) {
      const patch = isHighlightFinalDispatched(row)
        ? highlightEndedPatch(
            HighlightPublicationStatus.OUTCOME_UNKNOWN,
            HighlightErrorCode.HIGHLIGHT_YOUTUBE_OUTCOME_UNKNOWN,
            now,
          )
        : highlightEndedPatch(
            HighlightPublicationStatus.FAILED,
            toEnumMember(HighlightErrorCode, row.errorCode ?? '') ??
              HighlightErrorCode.HIGHLIGHT_YOUTUBE_FAILED,
            now,
          );
      const ended = await this.publications.patchUnchanged(row, {
        ...patch,
        generation: row.generation + 1,
      });
      if (ended) await this.events.announce(row.id);
    }
  }
}
