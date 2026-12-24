import type { Logger } from '@nestjs/common';
import type { CachedSettingsReader } from '@claw/shared-settings';
import {
  FileAction,
  FileEngineId,
  FileErrorCode,
  FileFormat,
  resolveFileFormat,
} from '@claw/shared-types';

import type { StreamCancellationService } from '../../chat-messages/services/stream-cancellation.service';
import type { LlmResponse } from '../../chat-messages/types/execution.types';
import type { FileRenderBody } from '../../chat-messages/types/file-render.types';
import type { WriterJob } from '../../chat-messages/types/file-writer.types';
import { cancelledFileReply } from '../../chat-messages/utilities/file-refusal.utility';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import { FileGenerationKind } from '../enums/file-generation-kind.enum';
import type { FinishedBefore, WrittenFileServices } from '../types/file-route.types';
import type { FileTransformRequest, FileTransformResult } from '../types/file-transform.types';
import type { FileFinish, FileWork } from '../types/file-work.types';
import { openFileJob, runFileJob } from '../utilities/file-job.utility';
import { removeLeftovers } from '../utilities/file-leftover.utility';
import { refusedBecause, stepSlot } from '../utilities/file-step.utility';
import { resultsReply } from '../utilities/file-turn-reply.utility';
import { qrText } from '../utilities/writer-brief.utility';

/**
 * What the converter does with a text a model wrote: the file itself, when no renderer makes it, and
 * the lock, the smaller size or the watermark the request asked for. The slot held since before the
 * writer ran goes with the last job: file-service counts or gives back that one.
 */
export class WrittenFileManager {
  constructor(
    private readonly logger: Logger,
    private readonly services: WrittenFileServices,
    private readonly tunables: CachedSettingsReader | undefined,
    // Absent: the work cannot be stopped from here.
    private readonly cancellation: StreamCancellationService | undefined,
  ) {}

  /** A QR code, or a data file made from the written JSON. Null: a renderer makes the file. */
  async convert(
    userId: string,
    work: FileWork,
    content: string,
    job: WriterJob,
  ): Promise<LlmResponse | null> {
    const qr = work.kind === FileGenerationKind.VISUAL ? qrText(content) : null;
    const format = work.convertTo ?? (qr === null ? null : resolveFileFormat(work.format));
    if (format === null) {
      return null;
    }
    const { finish } = work;
    const request: FileTransformRequest = {
      userId,
      reservation: {
        ...(finish === undefined ? job.slot : stepSlot(job.slot)),
        holdId: finish === undefined ? job.hold.reservationId : null,
      },
      ...(qr === null
        ? { action: FileAction.CONVERT, texts: [{ format: FileFormat.JSON, content }] }
        : {
            action: FileAction.CREATE,
            engine: FileEngineId.IMAGE,
            texts: [{ format: FileFormat.TXT, content: qr }],
          }),
      sources: [],
      outputFormats: [format],
      ops: [],
      locale: work.locale,
    };
    return this.underJob(work, job, async () => {
      const results = await this.services.transforms.run(request);
      return finish === undefined || results.every((result) => !result.ok)
        ? results
        : this.finished({ userId, work, format, finish }, job, results);
    });
  }

  /** The written file laid out first, then finished; nobody gets the one in between. */
  async renderAndFinish(
    work: FileWork,
    finish: FileFinish,
    body: FileRenderBody,
    job: WriterJob,
  ): Promise<LlmResponse> {
    const { userId } = body;
    const format = resolveFileFormat(work.format) ?? FileFormat.TXT;
    const failed = { format, ok: false as const, errorCode: FileErrorCode.CONVERSION_FAILED };
    return this.underJob(work, job, async () => {
      const generationId = await this.services.renderer.generate(body).catch(() => null);
      if (generationId === null) {
        return [failed];
      }
      const file = await this.services.rendered.wait(generationId, userId);
      if (!file.ok) {
        return [{ format, ...file }];
      }
      const { fileId, filename, mimeType, sizeBytes } = file;
      const outputs = [{ fileId, filename, mimeType, sizeBytes, format }];
      const laid = [{ format, ok: true as const, outputs, lossNotes: [], missed: [] }];
      return this.finished({ userId, work, format, finish }, job, laid);
    });
  }

  /** The file of a repeated turn whose converter had ended when the first run died. */
  async finishedBefore(
    userId: string,
    { slot, startTime, work }: FinishedBefore,
  ): Promise<LlmResponse | null> {
    const result = await this.services.transforms.finished(userId, slot);
    return result === null ? null : this.said([result], work, startTime);
  }

  private said(
    results: readonly FileTransformResult[],
    work: FileWork,
    startTime: number,
  ): LlmResponse {
    const { response, metadata } = resultsReply(results, work.notes, work.locale, startTime);
    return { ...response, fileTurnMetadata: metadata };
  }

  private async finished(
    file: { userId: string; work: FileWork; format: FileFormat; finish: FileFinish },
    job: WriterJob,
    before: readonly FileTransformResult[],
  ): Promise<FileTransformResult[]> {
    const { finish, format, userId, work } = file;
    const fileIds = before.flatMap((result) =>
      result.ok ? result.outputs.map((output) => output.fileId) : [],
    );
    const { reservationId: holdId } = job.hold;
    try {
      return await this.services.transforms.run({
        userId,
        // Named by the held slot: a repeat after a restart asks for its file by it.
        reservation: { ...job.slot, holdId },
        action: FileAction.EDIT,
        sources: fileIds.map((fileId) => ({ fileId })),
        outputFormats: [format],
        ops: finish.ops,
        locale: work.locale,
        ...(finish.secrets === undefined ? {} : { secrets: finish.secrets }),
      });
    } finally {
      if (!(await removeLeftovers(this.services.library, userId, fileIds))) {
        this.logger.error(`finished: user=${userId} a step file may remain`);
      }
    }
  }

  private async underJob(
    work: FileWork,
    job: WriterJob,
    make: () => Promise<FileTransformResult[]>,
  ): Promise<LlmResponse> {
    const { settings } = chatSettingsRegistry;
    const maxWaitMs = readChatSetting(this.tunables, settings.fileTurnMaxWaitMs);
    const file = openFileJob(this.cancellation, job.threadId, maxWaitMs);
    try {
      file.start();
      const results = await runFileJob(file, make);
      const nothing = results.every((result) => !result.ok);
      if (nothing) {
        // Already given back by file-service unless it never got the job; a second time does nothing.
        await job.hold.release(file.stopped() ? 'CANCELLED' : refusedBecause(results[0]));
      }
      return nothing && file.stopped()
        ? cancelledFileReply(job.startTime, job.usedFallback, work.locale)
        : this.said(results, work, job.startTime);
    } finally {
      file.close();
    }
  }
}
