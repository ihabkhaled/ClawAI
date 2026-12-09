import {
  type HighlightCreateUploadRequest,
  type HighlightCreateUploadResponse,
  HighlightErrorCode,
  type HighlightPolicySettings,
  type HighlightProbeResponse,
  type HighlightUploadView,
} from '@claw/shared-types';
import { Inject, Injectable, Logger } from '@nestjs/common';

import { HighlightUploadStatus } from '../../../../generated/prisma';
import { HIGHLIGHT_SOURCE_SECONDS_CEILING } from '../../contracts/constants/highlight-limits.constants';
import { HIGHLIGHT_CLAMD_MAX_STREAM_BYTES } from '../../contracts/constants/highlight-policy.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import { isHighlightPlatformPaidPlan } from '../../contracts/utilities/highlight-platform-paid.utility';
import {
  highlightFreeOpenUploadMaxBytes,
  highlightFreeUploadPoolMaxBytes,
  highlightOpenUploadMaxBytes,
  highlightUploadMaxBytes,
} from '../../contracts/utilities/highlight-upload-limit.utility';
import {
  highlightUploadDirectory,
  highlightUploadPartPath,
  highlightUploadSourcePath,
  highlightUploadsRoot,
  isHighlightUploadId,
} from '../../contracts/utilities/highlight-upload-path.utility';
import { HIGHLIGHT_MEDIA_ROOT } from '../../media/constants/highlight-media.constants';
import { HighlightAccessService } from '../../shared/services/highlight-access.service';
import type { HighlightCallerAccess } from '../../shared/types/highlight-access.types';
import { HighlightKeyedQueueService } from '../../shared/services/highlight-keyed-queue.service';
import { HighlightUploadFilesAdapter } from '../adapters/highlight-upload-files.adapter';
import {
  HIGHLIGHT_UPLOAD_ENDED_STATUSES,
  HIGHLIGHT_UPLOAD_OPEN_STATUSES,
} from '../constants/highlight-upload-status.constants';
import {
  HIGHLIGHT_UPLOAD_CHUNK_BYTES,
  HIGHLIGHT_UPLOAD_POOL_FULL,
  HIGHLIGHT_UPLOAD_STALE_MS,
} from '../constants/highlight-upload.constants';
import { HighlightUploadRepository } from '../repositories/highlight-upload.repository';
import type { HighlightUploadLimits, HighlightUploadRow } from '../types/highlight-upload.types';
import {
  highlightPartialUploadHours,
  highlightUploadChunkCount,
  highlightUploadChunkLength,
  highlightUploadChunkOffset,
  highlightUploadDailyCap,
  highlightUploadDayStart,
  highlightUploadExtension,
  highlightUploadHasChunk,
  highlightUploadIsComplete,
  highlightUploadReceived,
  highlightUploadSizeFits,
} from '../utilities/highlight-upload-rules.utility';
import { toHighlightUploadView } from '../utilities/highlight-upload-view.utility';
import { HighlightUploadKeepService } from './highlight-upload-keep.service';
import { HighlightUploadTokenService } from './highlight-upload-token.service';

/**
 * `/highlights/uploads` (ADR-254): create, chunk, complete, cancel, status. Every read and write is
 * the caller's own (another user's id is a 404, like an unknown one). Creating and completing is new
 * work and needs the feature-access rule; a chunk only needs the platform switches, because the
 * upload it belongs to was created under the full rule. One active upload per user, a daily cap
 * from the plan, a size cap and a per-user cap on open and queued bytes from the policy (lower on
 * Free, which also may only use part of the shared space), a length cap from the plan, and no file
 * name anywhere.
 *
 * ADR-259: `complete` only seals the file and QUEUES the check (status VALIDATING with the caller's limits).
 * The scan and the ffprobe run in the isolated highlight worker; this container never opens the bytes with a
 * parser, and never runs a process on them.
 */
@Injectable()
export class HighlightUploadRouteService {
  private readonly logger = new Logger(HighlightUploadRouteService.name);

  constructor(
    @Inject(HIGHLIGHT_MEDIA_ROOT) private readonly root: string,
    private readonly access: HighlightAccessService,
    private readonly repository: HighlightUploadRepository,
    private readonly files: HighlightUploadFilesAdapter,
    private readonly queue: HighlightKeyedQueueService,
    private readonly tokens: HighlightUploadTokenService,
    private readonly keep: HighlightUploadKeepService,
  ) {}

  async create(
    userId: string,
    body: HighlightCreateUploadRequest,
  ): Promise<HighlightCreateUploadResponse> {
    const caller = await this.access.requireNewWork(userId);
    this.requireFileSource(caller.policy.config);
    const extension = highlightUploadExtension(body.extension);
    if (extension === null)
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED);
    const maxBytes = highlightUploadMaxBytes(caller.policy.config);
    if (!highlightUploadSizeFits(body.sizeBytes, maxBytes)) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE);
    }
    const row = await this.queue.serialize(`user:${userId}`, async () => {
      // A create whose answer was lost is asked again with the same file: it gets the same upload.
      const again = await this.untouchedTwin(userId, extension, body.sizeBytes);
      if (again !== null) return again;
      await this.requireDailyRoom(userId, caller);
      return this.startInPlaceOfIdle(userId, extension, body.sizeBytes, caller);
    });
    return {
      ...toHighlightUploadView(row, null),
      maxSourceSeconds: Math.min(caller.plan.maxSourceSeconds, HIGHLIGHT_SOURCE_SECONDS_CEILING),
      maxUploadBytes: maxBytes,
    };
  }

  async chunk(
    userId: string,
    uploadId: string,
    index: number,
    body: unknown,
  ): Promise<HighlightUploadView> {
    const active = await this.access.requireActivePolicy();
    if (!this.access.featureAvailable(active.config)) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_FEATURE_DISABLED);
    }
    this.requireFileSource(active.config);
    return this.queue.serialize(uploadId, async () => {
      const row = await this.owned(userId, uploadId);
      if (row.status !== HighlightUploadStatus.UPLOADING) {
        throw new HighlightError(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
      }
      const length = highlightUploadChunkLength(
        index,
        row.sizeBytes,
        row.chunkBytes,
        row.totalChunks,
      );
      if (
        length === null ||
        Array.isArray(body) ||
        typeof body === 'string' ||
        !(body instanceof Buffer) ||
        body.length !== length
      ) {
        throw new HighlightError(HighlightErrorCode.HIGHLIGHT_UPLOAD_CHUNK_INVALID);
      }
      // A chunk that is already stored is not written again: a replay changes nothing.
      const partialHours = highlightPartialUploadHours(active.config);
      if (highlightUploadHasChunk(row.received, index)) {
        return toHighlightUploadView(row, null, partialHours);
      }
      const part = highlightUploadPartPath(this.root, row.id);
      if (part === null) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_NOT_FOUND);
      await this.write(part, highlightUploadChunkOffset(index, row.chunkBytes), body);
      const received = await this.repository.markReceived(userId, uploadId, index);
      if (received === null) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
      // The write restarted the idle clock: the answer says until when the upload is now kept.
      return toHighlightUploadView(
        { ...row, received: new Uint8Array(received), updatedAt: new Date() },
        null,
        partialHours,
      );
    });
  }

  async complete(userId: string, uploadId: string): Promise<HighlightUploadView> {
    const caller = await this.access.requireNewWork(userId);
    this.requireFileSource(caller.policy.config);
    const row = await this.owned(userId, uploadId);
    if (row.status !== HighlightUploadStatus.UPLOADING) return this.view(userId, row);
    if (!highlightUploadIsComplete(row.received, row.totalChunks)) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_UPLOAD_INCOMPLETE);
    }
    const { config } = caller.policy;
    const limits: HighlightUploadLimits = {
      maxSeconds: Math.min(caller.plan.maxSourceSeconds, HIGHLIGHT_SOURCE_SECONDS_CEILING),
      maxHeight: config.maxSourceHeight,
      maxBytes: BigInt(highlightUploadMaxBytes(config)),
    };
    // After every chunk write that was already running: a write cannot land in the sealed file.
    const sealed = await this.queue.serialize(uploadId, () => this.seal(row, limits));
    return toHighlightUploadView(sealed, null);
  }

  async status(userId: string, uploadId: string): Promise<HighlightUploadView> {
    const row = await this.owned(userId, uploadId);
    // A refused file (infected included) is deleted at the first look, not only at the sweeper's next pass.
    if (row.status === HighlightUploadStatus.REJECTED) {
      await this.queue.serialize(row.id, () => this.removeFiles(row.id)).catch(() => null);
    }
    return this.view(userId, row);
  }

  /** Idempotent: an upload that ended is done. A file a job is waiting for is not cancelled here. */
  async cancel(userId: string, uploadId: string): Promise<void> {
    const row = await this.owned(userId, uploadId);
    if (HIGHLIGHT_UPLOAD_ENDED_STATUSES.includes(row.status)) return;
    if (
      row.status === HighlightUploadStatus.READY &&
      (await this.repository.jobOf(row.id)) !== null
    ) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
    }
    await this.discard(row, HighlightUploadStatus.CANCELLED);
  }

  /** The user's own upload, or a 404 for an unknown id, a malformed one and somebody else's. */
  private async owned(userId: string, uploadId: string): Promise<HighlightUploadRow> {
    const row = isHighlightUploadId(uploadId)
      ? await this.repository.findOwned(userId, uploadId)
      : null;
    if (row === null) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_NOT_FOUND);
    return row;
  }

  private async view(userId: string, row: HighlightUploadRow): Promise<HighlightUploadView> {
    // Scanned and READY only; and a READY upload that a running or successful job took has nothing
    // left to hand out (an unsuccessful job's kept file does, ADR-270).
    const isReady = row.status === HighlightUploadStatus.READY && row.scannedAt !== null;
    const free = isReady && (await this.keep.isFree(await this.repository.jobOf(row.id)));
    const source: HighlightProbeResponse | null = free
      ? await this.tokens.sourceFor(userId, row)
      : null;
    return toHighlightUploadView(row, source, await this.keep.partialHours());
  }

  private requireFileSource(config: HighlightPolicySettings): void {
    if (config.fileSourceEnabled === false) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_FILE_SOURCE_DISABLED);
    }
  }

  private async requireDailyRoom(userId: string, caller: HighlightCallerAccess): Promise<void> {
    const today = await this.repository.countSince(userId, highlightUploadDayStart(new Date()));
    if (today >= highlightUploadDailyCap(caller.plan, caller.policy.config)) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_DAILY_UPLOAD_LIMIT);
    }
  }

  /**
   * The caller's own upload for this very file that has received nothing yet, if there is one. Its
   * idle clock restarts, so the sweeper does not take it before the first chunk arrives.
   */
  private async untouchedTwin(
    userId: string,
    extension: string,
    sizeBytes: number,
  ): Promise<HighlightUploadRow | null> {
    const open = await this.repository.openOfUser(userId);
    const twin = open.find(
      (row) =>
        row.status === HighlightUploadStatus.UPLOADING &&
        row.extension === extension &&
        row.sizeBytes === BigInt(sizeBytes) &&
        highlightUploadReceived(row.received, row.totalChunks).length === 0,
    );
    if (twin === undefined) return null;
    const isKept = await this.repository.touchUntouched(userId, twin.id);
    return isKept ? twin : null;
  }

  /**
   * Creates the new upload first and cancels the ones it replaces only then: a create refused for the
   * disk, the per-user cap or the file system leaves the caller's other upload as it was.
   */
  private async startInPlaceOfIdle(
    userId: string,
    extension: string,
    sizeBytes: number,
    caller: HighlightCallerAccess,
  ): Promise<HighlightUploadRow> {
    const replaced = await this.replaceableUploads(userId);
    await this.requireDisk(sizeBytes, caller.policy.config, replaced);
    const made = await this.start(userId, extension, sizeBytes, caller, replaced);
    for (const row of replaced) await this.discard(row, HighlightUploadStatus.CANCELLED);
    return made;
  }

  /**
   * One upload at a time: a busy one blocks a new one, an idle or finished one (a closed tab, a
   * checked file nobody used) is to be replaced. A file a job already reads is left alone.
   */
  private async replaceableUploads(userId: string): Promise<HighlightUploadRow[]> {
    const replaced: HighlightUploadRow[] = [];
    for (const row of await this.repository.openOfUser(userId)) {
      const isReady = row.status === HighlightUploadStatus.READY;
      if (isReady && (await this.repository.jobOf(row.id)) !== null) continue;
      const idleMs = Date.now() - row.updatedAt.getTime();
      if (!isReady && idleMs < HIGHLIGHT_UPLOAD_STALE_MS) {
        throw new HighlightError(HighlightErrorCode.HIGHLIGHT_CONCURRENCY_LIMIT);
      }
      replaced.push(row);
    }
    return replaced;
  }

  /** Room on the volume and inside the budget: sparse files only take what has been written. */
  private async requireDisk(
    sizeBytes: number,
    config: HighlightPolicySettings,
    replaced: readonly HighlightUploadRow[],
  ): Promise<void> {
    const free = await this.files.freeBytes(highlightUploadsRoot(this.root));
    const open =
      (await this.repository.openBytes()) -
      replaced.reduce((total, row) => total + row.sizeBytes, 0n);
    const size = BigInt(sizeBytes);
    // A file above the scanner's limit is large enough that the worker's private copy must fit as well.
    const needed = size > BigInt(HIGHLIGHT_CLAMD_MAX_STREAM_BYTES) ? size * 2n : size;
    const roomOnDisk = free !== null && free >= needed + BigInt(config.minFreeDiskBytes);
    if (!roomOnDisk || open + size > BigInt(config.diskBudgetBytes)) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_DISK_UNAVAILABLE);
    }
  }

  private async start(
    userId: string,
    extension: string,
    sizeBytes: number,
    caller: HighlightCallerAccess,
    replaced: readonly HighlightUploadRow[],
  ): Promise<HighlightUploadRow> {
    const { config } = caller.policy;
    const isFree = !caller.isAdmin && isHighlightPlatformPaidPlan(caller.planSlug);
    const row = await this.repository.createWithinUserLimit(
      {
        userId,
        extension,
        sizeBytes: BigInt(sizeBytes),
        chunkBytes: HIGHLIGHT_UPLOAD_CHUNK_BYTES,
        totalChunks: highlightUploadChunkCount(sizeBytes),
      },
      BigInt(
        isFree ? highlightFreeOpenUploadMaxBytes(config) : highlightOpenUploadMaxBytes(config),
      ),
      replaced.map((old) => old.id),
      isFree ? BigInt(highlightFreeUploadPoolMaxBytes(config)) : null,
    );
    if (row === null) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_UPLOAD_SPACE_LIMIT);
    if (row === HIGHLIGHT_UPLOAD_POOL_FULL) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_DISK_UNAVAILABLE);
    }
    const directory = highlightUploadDirectory(this.root, row.id);
    const part = highlightUploadPartPath(this.root, row.id);
    try {
      if (directory === null || part === null) throw new Error('bad upload id');
      await this.files.prepare(directory, part, row.sizeBytes);
    } catch {
      this.logger.warn(`upload ${row.id}: the file could not be prepared`);
      await this.drop(row.id);
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_DISK_UNAVAILABLE);
    }
    return row;
  }

  private async write(part: string, offset: number, data: Buffer): Promise<void> {
    try {
      await this.files.writeAt(part, offset, data);
    } catch (error: unknown) {
      const full = error instanceof Error && 'code' in error && error.code === 'ENOSPC';
      this.logger.warn(`an upload chunk could not be written${full ? ' (disk full)' : ''}`);
      throw new HighlightError(
        full
          ? HighlightErrorCode.HIGHLIGHT_DISK_UNAVAILABLE
          : HighlightErrorCode.HIGHLIGHT_CAPACITY,
      );
    }
  }

  /**
   * Seals the finished file (flushed, renamed to `source.bin`) and queues the check for the isolated worker:
   * VALIDATING with the limits of this caller's plan and the policy. A file that is not the size recorded, or
   * is past the cap, is refused here (a size is not a parse of the bytes).
   */
  private async seal(
    row: HighlightUploadRow,
    limits: HighlightUploadLimits,
  ): Promise<HighlightUploadRow> {
    const current = await this.repository.findOwned(row.userId, row.id);
    if (current?.status !== HighlightUploadStatus.UPLOADING) return current ?? row;
    const refusal = await this.sealFile(row, limits);
    if (refusal !== null) return this.refuse(row, refusal);
    const queued = await this.repository.queueCheck(row.id, limits);
    return queued
      ? { ...row, status: HighlightUploadStatus.VALIDATING }
      : ((await this.repository.findOwned(row.userId, row.id)) ?? row);
  }

  /** Null when the file is sealed as `source.bin`; else the code it is refused with. */
  private async sealFile(
    row: HighlightUploadRow,
    limits: HighlightUploadLimits,
  ): Promise<HighlightErrorCode | null> {
    const part = highlightUploadPartPath(this.root, row.id);
    const source = highlightUploadSourcePath(this.root, row.id);
    if (part === null || source === null) return HighlightErrorCode.HIGHLIGHT_INVALID_STATE;
    try {
      if ((await this.files.fileBytes(part)) !== row.sizeBytes) {
        return HighlightErrorCode.HIGHLIGHT_SOURCE_INCOMPLETE;
      }
      if (row.sizeBytes > limits.maxBytes) return HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE;
      await this.files.flush(part);
      await this.files.rename(part, source);
      return null;
    } catch {
      this.logger.warn(`upload ${row.id}: the file could not be sealed`);
      return HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE;
    }
  }

  private async refuse(
    row: HighlightUploadRow,
    code: HighlightErrorCode,
  ): Promise<HighlightUploadRow> {
    await this.removeFiles(row.id);
    await this.repository.transition(
      row.id,
      [HighlightUploadStatus.UPLOADING],
      HighlightUploadStatus.REJECTED,
      { failureCode: code },
    );
    return { ...row, status: HighlightUploadStatus.REJECTED, failureCode: code };
  }

  /** Ends an open upload: the status first, then its folder. */
  private async discard(row: HighlightUploadRow, to: HighlightUploadStatus): Promise<void> {
    await this.repository.transition(row.id, [...HIGHLIGHT_UPLOAD_OPEN_STATUSES], to);
    await this.queue.serialize(row.id, () => this.removeFiles(row.id));
  }

  private async drop(id: string): Promise<void> {
    await this.removeFiles(id);
    await this.repository.deleteRow(id);
  }

  private async removeFiles(id: string): Promise<void> {
    const directory = highlightUploadDirectory(this.root, id);
    if (directory !== null) await this.files.removeDirectory(directory);
  }
}
