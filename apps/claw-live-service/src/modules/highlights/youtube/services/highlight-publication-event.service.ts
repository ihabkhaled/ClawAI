import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { EventPattern, HighlightEventType } from '@claw/shared-types';

import { HIGHLIGHT_EVENT_PORT } from '../../contracts/constants/highlight-tokens.constants';
import type { EventPort } from '../../contracts/ports/highlight-event.port';
import { toHighlightPublicationView } from '../../shared/utilities/highlight-publication-view.utility';
import {
  HIGHLIGHT_FINISHED_GIVE_UP_MS,
  HIGHLIGHT_UPLOAD_SWEEP_BATCH,
} from '../constants/highlight-youtube-upload.constants';
import { HighlightPublicationRepository } from '../repositories/highlight-publication.repository';
import { HighlightUploadQueueRepository } from '../repositories/highlight-upload-queue.repository';
import { toHighlightFinishedPublication } from '../utilities/highlight-publication-event.utility';
import { highlightRequeueAt } from '../utilities/highlight-upload-schedule.utility';

/**
 * What the outside learns about an upload: a live frame on the job stream (best effort) and one
 * `highlight.publication_finished` event per ended upload, sent from its pending marker.
 */
@Injectable()
export class HighlightPublicationEventService {
  private readonly logger = new Logger(HighlightPublicationEventService.name);

  constructor(
    private readonly publications: HighlightPublicationRepository,
    private readonly queue: HighlightUploadQueueRepository,
    private readonly rabbit: RabbitMQService,
    @Optional() @Inject(HIGHLIGHT_EVENT_PORT) private readonly events?: EventPort,
  ) {}

  async announce(publicationId: string): Promise<void> {
    if (this.events === undefined) return;
    try {
      const row = await this.publications.findById(publicationId);
      if (row === null) return;
      const view = toHighlightPublicationView(row);
      await this.events.publish(row.jobId, {
        type: HighlightEventType.PUBLICATION_UPDATED,
        data: {
          publicationId: view.id,
          clipId: view.clipId,
          status: view.status,
          progressPercent: view.progressPercent,
          errorCode: view.errorCode,
          videoId: view.videoId,
        },
      });
    } catch {
      this.logger.warn(`publication ${publicationId}: live frame not sent`);
    }
  }

  async flushFinished(now: Date): Promise<void> {
    for (const row of await this.queue.listFinishedDue(now, HIGHLIGHT_UPLOAD_SWEEP_BATCH)) {
      const marker = row.finishedEventPendingAt;
      if (marker === null) continue;
      try {
        const payload = toHighlightFinishedPublication(row, now);
        if (payload !== null) {
          await this.rabbit.publishConfirmed(EventPattern.HIGHLIGHT_PUBLICATION_FINISHED, payload);
        }
        await this.queue.moveFinishedMarker(row.id, marker, null);
      } catch {
        const expired = now.getTime() - row.createdAt.getTime() > HIGHLIGHT_FINISHED_GIVE_UP_MS;
        this.logger.warn(`publication ${row.id}: finished event not accepted`);
        await this.queue.moveFinishedMarker(
          row.id,
          marker,
          expired ? null : highlightRequeueAt(row.createdAt, now),
        );
      }
    }
  }
}
