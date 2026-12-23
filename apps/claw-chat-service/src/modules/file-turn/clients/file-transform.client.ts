import { Injectable, Logger } from '@nestjs/common';
import { FileErrorCode, FileFormat } from '@claw/shared-types';
import { httpPost } from '@claw/shared-utilities';

import { AppConfig } from '../../../app/config/app.config';
import { FileStillRunningError } from '../../../common/errors';
import { buildInterServiceAuthHeader, httpRequest } from '../../../common/utilities';
import type { FileSlot } from '../../chat-messages/types/file-render.types';
import { linkReplyLocale } from '../../chat-messages/utilities/link-file-reply.utility';
import {
  FILE_ALREADY_RUNNING_REASON,
  FILE_LOOKUP_TIMEOUT_MS,
  FILE_STOPPED_REASON,
  FILE_TRANSFORM_CAPABILITIES_PATH,
  FILE_TRANSFORM_FINISHED_PATH,
  FILE_TRANSFORM_PATH,
  TRANSFORM_CAPABILITIES_TTL_MS,
  TRANSFORM_FALLBACK_WAIT_MS,
  TRANSFORM_REPEAT_RETRY_MS,
} from '../constants/file-turn.constants';
import { FileStepName } from '../enums/file-step-name.enum';
import type { FileJob } from '../types/file-job.types';
import type {
  FileTransformCapabilities,
  FileTransformRequest,
  FileTransformResult,
} from '../types/file-transform.types';
import { currentFileJob } from '../utilities/file-job.utility';
import { fileTurnText } from '../utilities/file-turn-reply.utility';

/**
 * chat-service's one call for work on existing bytes. file-service checks the owner, scans, runs the
 * isolated worker, verifies, stores and settles the allowance. The body may hold a password: nothing
 * here logs a body or an error's text.
 */
@Injectable()
export class FileTransformClient {
  private readonly logger = new Logger(FileTransformClient.name);
  private known: { value: FileTransformCapabilities; until: number } | null = null;

  /**
   * One result per asked format; a call that did not complete is a failed one. Each format is a call
   * of its own, so what is finished is kept when the user presses Stop or the turn's time is over:
   * file-service ends the open job and gives its slot back as soon as this side hangs up. Throws only
   * `FileStillRunningError`, when an earlier delivery of this turn is still at the same job.
   */
  async run(request: FileTransformRequest): Promise<FileTransformResult[]> {
    currentFileJob()?.step(FileStepName.MAKING);
    const results = await this.runFormats(request);
    // The results are checked (made, left out, failed) before the reply says what came out.
    currentFileJob()?.step(FileStepName.CHECKING);
    return results;
  }

  private async runFormats(request: FileTransformRequest): Promise<FileTransformResult[]> {
    const known = await this.capabilities();
    const perFormat = known?.maxWaitMsPerFormat ?? TRANSFORM_FALLBACK_WAIT_MS;
    const { outputFormats, reservation } = request;
    if (outputFormats.length < 2 || outputFormats.length > (known?.maxFormats ?? 0)) {
      return this.runOnce(request, perFormat * outputFormats.length);
    }
    const results: FileTransformResult[] = [];
    for (const [index, format] of outputFormats.entries()) {
      const one = {
        ...request,
        outputFormats: [format],
        reservation: { ...reservation, operationIndex: reservation.operationIndex + index },
      };
      results.push(...(await this.runOnce(one, perFormat)));
    }
    return results;
  }

  private async runOnce(
    request: FileTransformRequest,
    longestMs: number,
  ): Promise<FileTransformResult[]> {
    const job = currentFileJob();
    const timeout = Math.min(longestMs, job?.msLeft() ?? longestMs);
    if (job?.stopped() === true || timeout <= 0) {
      return this.failed(request.outputFormats, FileErrorCode.TIMEOUT, job);
    }
    try {
      const answer = await httpPost<{ results?: FileTransformResult[] }>(
        `${AppConfig.get().FILE_SERVICE_URL}${FILE_TRANSFORM_PATH}`,
        request,
        {
          timeout,
          headers: { Authorization: buildInterServiceAuthHeader() },
          ...(job === undefined ? {} : { signal: job.signal }),
        },
      );
      if (Array.isArray(answer.results) && answer.results.length > 0) {
        this.assertNotRunning(answer.results, request.locale);
        return answer.results;
      }
      this.logger.warn('run: file-service answered without results');
      return this.failed(request.outputFormats, FileErrorCode.CONVERSION_FAILED);
    } catch (error: unknown) {
      if (error instanceof FileStillRunningError) {
        throw error;
      }
      const code = error instanceof Error ? String(Reflect.get(error, 'code') ?? '') : '';
      const timedOut = code === 'ECONNABORTED' || code === 'ETIMEDOUT';
      this.logger.warn(`run: did not complete timedOut=${String(timedOut)} code=${code}`);
      if (job?.stopped() === true) {
        // The hang-up may have crossed the end of the job: a file that was made is the answer, not a Stop.
        const made = await this.finished(request.userId, request.reservation);
        if (made?.ok === true) {
          return [made];
        }
      }
      return this.failed(
        request.outputFormats,
        timedOut || job?.stopped() === true
          ? FileErrorCode.TIMEOUT
          : FileErrorCode.ENGINE_UNAVAILABLE,
        job,
      );
    }
  }

  /**
   * What the job named by this slot gave, when a restart lost its answer. Null: nothing is kept, or
   * file-service cannot say.
   */
  async finished(userId: string, slot: FileSlot): Promise<FileTransformResult | null> {
    const query = new URLSearchParams({
      userId,
      userMessageId: slot.userMessageId,
      operationIndex: String(slot.operationIndex),
      regenerateCounter: String(slot.regenerateCounter),
    });
    try {
      const response = await httpRequest<{ result: FileTransformResult | null }>({
        url: `${AppConfig.get().FILE_SERVICE_URL}${FILE_TRANSFORM_FINISHED_PATH}?${query.toString()}`,
        method: 'GET',
        headers: { Authorization: buildInterServiceAuthHeader() },
        timeoutMs: FILE_LOOKUP_TIMEOUT_MS,
      });
      return response.ok ? response.data.result : null;
    } catch (error: unknown) {
      this.logger.warn(`finished: ${error instanceof Error ? error.message : 'error'}`);
      return null;
    }
  }

  private assertNotRunning(results: readonly FileTransformResult[], locale?: string): void {
    const running = results.some(
      (result) => !result.ok && result.errorParams?.['reason'] === FILE_ALREADY_RUNNING_REASON,
    );
    if (running) {
      this.logger.warn('assertNotRunning: an earlier delivery of this job has not ended yet');
      const said = fileTurnText('notFinished', linkReplyLocale(locale, ''));
      throw new FileStillRunningError(TRANSFORM_REPEAT_RETRY_MS, said);
    }
  }

  /** The engines that are switched on, or null when file-service cannot say. */
  async capabilities(): Promise<FileTransformCapabilities | null> {
    if (this.known !== null && this.known.until > Date.now()) {
      return this.known.value;
    }
    try {
      const response = await httpRequest<FileTransformCapabilities>({
        url: `${AppConfig.get().FILE_SERVICE_URL}${FILE_TRANSFORM_CAPABILITIES_PATH}`,
        method: 'GET',
        headers: { Authorization: buildInterServiceAuthHeader() },
        timeoutMs: FILE_LOOKUP_TIMEOUT_MS,
      });
      if (!response.ok || !Array.isArray(response.data.engines)) {
        return null;
      }
      this.known = { value: response.data, until: Date.now() + TRANSFORM_CAPABILITIES_TTL_MS };
      return response.data;
    } catch (error: unknown) {
      this.logger.warn(`capabilities: ${error instanceof Error ? error.message : 'error'}`);
      return null;
    }
  }

  private failed(
    formats: readonly FileFormat[],
    errorCode: FileErrorCode,
    job?: FileJob,
  ): FileTransformResult[] {
    const errorParams = job?.stopped() === true ? { reason: FILE_STOPPED_REASON } : undefined;
    return formats.map((format) => ({
      format,
      ok: false,
      errorCode,
      ...(errorParams === undefined ? {} : { errorParams }),
    }));
  }
}
