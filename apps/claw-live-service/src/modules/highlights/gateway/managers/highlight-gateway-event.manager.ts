import { Inject, Injectable } from '@nestjs/common';

import { HighlightJobStatus } from '../../../../generated/prisma';
import { HIGHLIGHT_EVENT_PORT } from '../../contracts/constants/highlight-tokens.constants';
import type { EventPort } from '../../contracts/ports/highlight-event.port';
import { HIGHLIGHT_GATEWAY_EVENT_AFTER_RELEASE_MS } from '../constants/highlight-gateway.constants';
import { HighlightGatewayRepository } from '../repositories/highlight-gateway.repository';
import type { HighlightGatewayJob } from '../types/highlight-gateway-record.types';
import type {
  HighlightGatewayEventDiscard,
  HighlightGatewayEventPublish,
} from '../types/highlight-gateway.types';
import { highlightLeaseRefusal } from '../utilities/highlight-gateway-refusal.utility';
import { HighlightGatewayLeaseManager } from './highlight-gateway-lease.manager';

/**
 * The job stream's frames from the engine. A frame is accepted for a job the caller holds, or one it
 * just let go of (the engine reports a pause or an end after the release); a replay buffer is
 * dropped only for a job that was deleted.
 */
@Injectable()
export class HighlightGatewayEventManager {
  constructor(
    private readonly leases: HighlightGatewayLeaseManager,
    private readonly repository: HighlightGatewayRepository,
    @Inject(HIGHLIGHT_EVENT_PORT) private readonly events: EventPort,
  ) {}

  async publish(body: HighlightGatewayEventPublish): Promise<{ ok: true }> {
    const job = await this.leases.job(body.jobId);
    if (job === null || !this.isFresh(job, body.generation)) {
      throw highlightLeaseRefusal('no frame is accepted for this job now');
    }
    await this.events.publish(job.id, body.event);
    return { ok: true };
  }

  async discard(body: HighlightGatewayEventDiscard): Promise<{ ok: true }> {
    const [job, tombstone] = await Promise.all([
      this.repository.findJob(body.jobId),
      this.repository.findTombstone(body.jobId),
    ]);
    if (job !== null || tombstone === null) {
      throw highlightLeaseRefusal('only a deleted job loses its replay buffer');
    }
    await this.events.discard(body.jobId);
    return { ok: true };
  }

  private isFresh(job: HighlightGatewayJob, generation: number | null): boolean {
    const isRecent =
      Date.now() - job.updatedAt.getTime() < HIGHLIGHT_GATEWAY_EVENT_AFTER_RELEASE_MS;
    // Every release and every end move the generation on by exactly one.
    return generation === null
      ? isRecent && job.status !== HighlightJobStatus.RUNNING
      : job.generation === generation || (job.generation === generation + 1 && isRecent);
  }
}
