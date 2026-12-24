import { Injectable, Logger } from '@nestjs/common';
import { FileErrorCode } from '@claw/shared-types';

import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader, httpRequest } from '../../../common/utilities';
import { waitMs } from '../../chat-messages/utilities/speech-rate-limit.utility';
import { RENDER_POLL_MS } from '../constants/file-route.constants';
import {
  FILE_LOOKUP_TIMEOUT_MS,
  FILE_STOPPED_REASON,
  TRANSFORM_FALLBACK_WAIT_MS,
} from '../constants/file-turn.constants';
import type { RenderedFile } from '../types/file-route.types';
import type { GenerationRecord } from '../types/rendered-file.types';
import { currentFileJob } from '../utilities/file-job.utility';

/**
 * Waits for a file file-generation-service is laying out, when there is more to do with it. The wait
 * ends with the file, its failure, a Stop, or the time limit of the turn.
 */
@Injectable()
export class RenderedFileClient {
  private readonly logger = new Logger(RenderedFileClient.name);

  async wait(generationId: string, userId: string): Promise<RenderedFile> {
    const job = currentFileJob();
    const deadline = Date.now() + (job?.msLeft() ?? TRANSFORM_FALLBACK_WAIT_MS);
    while (Date.now() < deadline) {
      if (job?.stopped() === true) {
        return {
          ok: false,
          errorCode: FileErrorCode.TIMEOUT,
          errorParams: { reason: FILE_STOPPED_REASON },
        };
      }
      const record = await this.read(generationId);
      const done = record === null ? null : outcomeOf(record, userId);
      if (done !== null) {
        return done;
      }
      await waitMs(RENDER_POLL_MS, job?.signal);
    }
    this.logger.warn(`wait: ${generationId} is not finished in time`);
    return { ok: false, errorCode: FileErrorCode.TIMEOUT };
  }

  /** Null for an answer that did not come: it is asked for again. */
  private async read(generationId: string): Promise<GenerationRecord | null> {
    try {
      const response = await httpRequest<GenerationRecord>({
        url: `${AppConfig.get().FILE_GENERATION_SERVICE_URL}/api/v1/internal/file-generations/${encodeURIComponent(generationId)}`,
        method: 'GET',
        headers: { Authorization: buildInterServiceAuthHeader() },
        timeoutMs: FILE_LOOKUP_TIMEOUT_MS,
      });
      return response.ok ? response.data : null;
    } catch (error: unknown) {
      this.logger.warn(`read: ${error instanceof Error ? error.message : 'error'}`);
      return null;
    }
  }
}

/** Null while it is still being made. */
function outcomeOf(record: GenerationRecord, userId: string): RenderedFile | null {
  if (record.userId !== userId) {
    return { ok: false, errorCode: FileErrorCode.SOURCE_MISSING };
  }
  const asset = record.assets?.at(0);
  if (record.status === 'COMPLETED') {
    return asset === undefined
      ? { ok: false, errorCode: FileErrorCode.CONVERSION_FAILED }
      : {
          ok: true,
          fileId: asset.storageKey,
          filename: record.filename ?? 'file',
          mimeType: asset.mimeType ?? '',
          sizeBytes: asset.sizeBytes ?? 0,
        };
  }
  const ended = ['FAILED', 'TIMED_OUT', 'CANCELLED'].includes(record.status);
  const code = Object.values(FileErrorCode).find((known) => known === record.errorCode);
  return ended
    ? {
        ok: false,
        errorCode: code ?? FileErrorCode.CONVERSION_FAILED,
        ...(record.errorParams ? { errorParams: record.errorParams } : {}),
      }
    : null;
}
