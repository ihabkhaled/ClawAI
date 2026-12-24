import { Injectable, Logger } from '@nestjs/common';
import { ArchiveResultCode } from '@claw/shared-types';

import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader, httpRequest } from '../../../common/utilities';
import { fileCallLimits } from '../../file-turn/utilities/file-job.utility';
import type {
  ArchiveOperationCall,
  ArchiveOperationResponse,
  ArchiveStateResponse,
} from '../types/archive-turn.types';

/**
 * chat-service's two calls about an uploaded archive (ADR-312). The operation's body holds the
 * user's passwords: nothing here logs a body or a response error's text.
 */
@Injectable()
export class ArchiveOperationClient {
  private readonly logger = new Logger(ArchiveOperationClient.name);

  /** Null when the file is unknown to this user or file-service cannot say. */
  async state(
    fileId: string,
    userId: string,
    timeoutMs: number,
  ): Promise<ArchiveStateResponse | null> {
    try {
      const response = await httpRequest<ArchiveStateResponse>({
        url: `${this.fileUrl(fileId)}/archive-state?userId=${encodeURIComponent(userId)}`,
        method: 'GET',
        headers: { Authorization: buildInterServiceAuthHeader() },
        timeoutMs,
      });
      return response.ok ? response.data : null;
    } catch (error: unknown) {
      this.logger.warn(
        `state: file ${fileId} - ${error instanceof Error ? error.message : 'error'}`,
      );
      return null;
    }
  }

  /** Never throws: a call that did not complete is a FAILED result with its reason. */
  async run(call: ArchiveOperationCall, timeoutMs: number): Promise<ArchiveOperationResponse> {
    const { fileId, ...body } = call;
    try {
      const response = await httpRequest<ArchiveOperationResponse>({
        url: `${this.fileUrl(fileId)}/archive-operation`,
        method: 'POST',
        headers: { Authorization: buildInterServiceAuthHeader() },
        body,
        ...fileCallLimits(timeoutMs),
      });
      if (response.ok) {
        return response.data;
      }
      this.logger.warn(`run: file ${fileId} status=${String(response.status)}`);
      return failed(`HTTP_${String(response.status)}`);
    } catch (error: unknown) {
      const timedOut = error instanceof Error && /abort|timeout/iu.test(error.message);
      this.logger.warn(`run: file ${fileId} did not complete timedOut=${String(timedOut)}`);
      return failed(timedOut ? 'TIMED_OUT' : 'FILE_SERVICE_UNAVAILABLE');
    }
  }

  private fileUrl(fileId: string): string {
    return `${AppConfig.get().FILE_SERVICE_URL}/api/v1/internal/files/${encodeURIComponent(fileId)}`;
  }
}

function failed(reasonCode: string): ArchiveOperationResponse {
  return {
    code: ArchiveResultCode.FAILED,
    reasonCode,
    sourceFilename: '',
    fileCount: 0,
    skippedCount: 0,
    skipped: [],
    sourcePasswordIndex: null,
    sourceLocked: false,
  };
}
