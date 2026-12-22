import { Inject, Injectable, Logger, Optional } from '@nestjs/common';

import { HighlightJobStatus, type Prisma } from '../../../../generated/prisma';
import {
  HIGHLIGHT_CLIP_STORE_PORT,
  HIGHLIGHT_EVENT_PORT,
  HIGHLIGHT_MEDIA_WORKSPACE_PORT,
  HIGHLIGHT_PUBLICATION_PORT,
  HIGHLIGHT_TIKTOK_PORT,
  HIGHLIGHT_UPLOAD_PORT,
} from '../../contracts/constants/highlight-tokens.constants';
import { HighlightLeaseLostError } from '../../contracts/errors/highlight-lease-lost.error';
import type { ClipStorePort } from '../../contracts/ports/highlight-clip-store.port';
import type { DeletionPort } from '../../contracts/ports/highlight-deletion.port';
import type { EventPort } from '../../contracts/ports/highlight-event.port';
import type { MediaWorkspacePort } from '../../contracts/ports/highlight-media-workspace.port';
import type { PublicationPort } from '../../contracts/ports/highlight-publication.port';
import type { HighlightTiktokPort } from '../../contracts/ports/highlight-tiktok.port';
import type { HighlightUploadPort } from '../../contracts/ports/highlight-upload.port';
import type { HighlightJobLease } from '../../contracts/types/highlight-job.types';
import { HIGHLIGHT_CLIP_ASSET_KINDS } from '../../jobs/constants/highlight-job.constants';
import { HighlightPurgeRepository } from '../repositories/highlight-purge.repository';
import type { HighlightPurgeAsset } from '../types/highlight-retention.types';

/**
 * Removes one job: cancels its uploads, writes the tombstone and deletes its rows, then removes its
 * files and replay buffer. The rows go first, so a late worker can write nothing under the job;
 * a file that stays behind belongs to a tombstoned job, which the sweepers remove. The immutable
 * rights and money rows stay, and a video already on YouTube stays on YouTube.
 */
@Injectable()
export class HighlightJobPurgeService implements DeletionPort {
  private readonly logger = new Logger(HighlightJobPurgeService.name);

  constructor(
    private readonly repository: HighlightPurgeRepository,
    @Optional()
    @Inject(HIGHLIGHT_PUBLICATION_PORT)
    private readonly publications?: PublicationPort,
    @Optional()
    @Inject(HIGHLIGHT_CLIP_STORE_PORT)
    private readonly store?: ClipStorePort,
    @Optional()
    @Inject(HIGHLIGHT_MEDIA_WORKSPACE_PORT)
    private readonly workspace?: MediaWorkspacePort,
    @Optional() @Inject(HIGHLIGHT_EVENT_PORT) private readonly events?: EventPort,
    @Optional() @Inject(HIGHLIGHT_UPLOAD_PORT) private readonly uploads?: HighlightUploadPort,
    @Optional() @Inject(HIGHLIGHT_TIKTOK_PORT) private readonly tiktok?: HighlightTiktokPort,
  ) {}

  /** The engine's call for a DELETING job. A job already gone is done. */
  async purgeJob(lease: HighlightJobLease): Promise<void> {
    const job = await this.repository.findCandidate(lease.jobId);
    if (job === null) return;
    const held = job.status === HighlightJobStatus.DELETING && job.generation === lease.generation;
    const erased =
      held &&
      (await this.erase(lease.jobId, {
        status: HighlightJobStatus.DELETING,
        generation: lease.generation,
      }));
    if (erased || (await this.repository.findCandidate(lease.jobId)) === null) return;
    throw new HighlightLeaseLostError();
  }

  /** Erases the job when it still matches `fence`; false when it does not. */
  async erase(jobId: string, fence: Prisma.HighlightJobWhereInput): Promise<boolean> {
    await this.attempt(jobId, 'upload cancel', () => this.publications?.cancelForJob(jobId));
    await this.attempt(jobId, 'tiktok cancel', () => this.tiktok?.cancelForJob(jobId));
    const assets = await this.repository.listAssets(jobId);
    // The video file an upload job read: named before the job's row goes, removed after it did.
    const uploadId = await this.uploads?.uploadOfJob(jobId).catch(() => null);
    if (!(await this.repository.deleteWithTombstone(jobId, fence))) return false;
    await this.removeFiles(jobId, assets);
    if (uploadId !== undefined && uploadId !== null) {
      const id = uploadId;
      await this.attempt(jobId, 'uploaded file', () => this.uploads?.remove(id));
    }
    await this.attempt(jobId, 'replay discard', () => this.events?.discard(jobId));
    this.logger.log(`job ${jobId} purged`);
    return true;
  }

  private async removeFiles(jobId: string, assets: readonly HighlightPurgeAsset[]): Promise<void> {
    for (const asset of assets) {
      if (!HIGHLIGHT_CLIP_ASSET_KINDS.includes(asset.kind)) continue;
      await this.attempt(jobId, 'clip file', () => this.store?.delete(asset.relativePath));
    }
    await this.attempt(jobId, 'job files', () => this.workspace?.removeJobFiles(jobId));
  }

  /** The rows are what must go; a step that fails here is logged and cleaned up later. */
  private async attempt(
    jobId: string,
    step: string,
    run: () => Promise<void> | undefined,
  ): Promise<void> {
    try {
      await run();
    } catch {
      this.logger.warn(`purge of job ${jobId}: ${step} failed`);
    }
  }
}
