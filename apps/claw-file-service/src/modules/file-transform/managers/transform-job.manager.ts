import * as fsp from 'node:fs/promises';

import { type JobReplyOutput, prepareJob, sendJob } from '@claw/shared-convert';
import { overLimit, verifyLimitsFrom } from '@claw/shared-output-verify';
import { CachedSettingsReader } from '@claw/shared-settings';
import {
  FileErrorCode,
  FileOpType,
  FileOrigin,
  FilePasswordMode,
  type FileProvenance,
  inheritProvenance,
} from '@claw/shared-types';
import { createScratchDirectory } from '@claw/shared-utilities';
import { Injectable, Logger } from '@nestjs/common';

import { AppConfig } from '../../../app/config/app.config';
import { isScannerNeverReached } from '../../../common/utilities/security-verdict.utility';
import { FilesService } from '../../files/services/files.service';
import { MAX_FILE_SIZE } from '../../files/types/files.types';
import {
  DEFAULT_OUTPUT_NAME,
  TRANSFORM_STAGING_PREFIX,
} from '../constants/file-transform.constants';
import type { TransformMiss } from '../dto/file-transform.dto';
import type {
  DoneReply,
  KeptOutput,
  OutputRefusal,
  StagedOutput,
  TransformAttempt,
  TransformJob,
} from '../types/file-transform.types';
import { formatMime } from '../utilities/format-lookup.utility';
import { assertOutput } from '../utilities/output-check.utility';
import { refusalOf } from '../utilities/output-failure.utility';
import { isArchiveEntry, outputNames } from '../utilities/output-name.utility';
import { refuse } from '../utilities/transform-refusal.utility';

/** One output format: the job is sent, and what comes back is scanned, verified and kept, or nothing is. */
@Injectable()
export class TransformJobManager {
  private readonly logger = new Logger(TransformJobManager.name);

  constructor(
    private readonly filesService: FilesService,
    private readonly settings: CachedSettingsReader,
  ) {}

  /** Never throws for anything a user can cause; an answer without `ok` left no file behind. */
  async run(job: TransformJob): Promise<TransformAttempt> {
    const { request, sources, engine, format, signal } = job;
    const inputs = sources.map((source) => ({
      format: source.format,
      bytes: source.bytes,
      name: source.name,
    }));
    const { locale, ops, secrets } = request;
    const prepared = prepareJob(
      { engine, inputs, ops, outputFormat: format, locale, secrets },
      this.settings,
    );
    if (!prepared.ok) {
      return { format, ...prepared };
    }
    const outputDir = await createScratchDirectory(TRANSFORM_STAGING_PREFIX);
    try {
      const { header, files } = await sendJob({
        baseUrl: AppConfig.get().CONVERT_WORKER_URL,
        header: prepared.header,
        inputPaths: sources.map((source) => source.path),
        outputDir,
        signal,
      });
      return header.ok ? await this.keep(job, header, files) : { format, ...header };
    } catch (error: unknown) {
      if (!signal.aborted) {
        const cause = error instanceof Error ? error.name : 'error';
        this.logger.error(`run: the result could not be kept — ${cause}`);
      }
      const errorCode = signal.aborted ? FileErrorCode.TIMEOUT : FileErrorCode.STORAGE_FAILED;
      return { format, ...refuse(errorCode) };
    } finally {
      await fsp.rm(outputDir, { recursive: true, force: true });
    }
  }

  private async keep(
    job: TransformJob,
    reply: DoneReply,
    files: readonly string[],
  ): Promise<TransformAttempt> {
    const { format, request } = job;
    const kept: KeptOutput[] = [];
    const missed = this.missesOf(job, reply);
    try {
      for (const staged of this.stagedOutputs(job, reply, files)) {
        const outcome = await this.keepOne(job, staged);
        if (!('ok' in outcome)) {
          kept.push(outcome);
          continue;
        }
        // One file is all or nothing, and a scanner that is down says nothing about any file.
        if (files.length === 1 || outcome.errorCode === FileErrorCode.SCANNER_UNAVAILABLE) {
          await this.discard(request.userId, kept);
          return { format, ...outcome };
        }
        const { errorCode, errorParams } = outcome;
        missed.push({ name: staged.filename, errorCode, errorParams });
      }
    } catch (error: unknown) {
      await this.discard(request.userId, kept);
      throw error;
    }
    if (kept.length === 0) {
      const [first] = missed;
      return {
        format,
        ...refuse(first?.errorCode ?? FileErrorCode.CONVERSION_FAILED, first?.errorParams),
      };
    }
    const { info, lossNotes = [] } = reply;
    return { ok: true, format, outputs: kept, lossNotes, missed, info };
  }

  private stagedOutputs(
    job: TransformJob,
    reply: DoneReply,
    files: readonly string[],
  ): StagedOutput[] {
    const names = outputNames(job, reply.outputs);
    return reply.outputs.flatMap((output, index) => {
      const path = files.at(index);
      return path === undefined
        ? []
        : [
            {
              path,
              format: output.format,
              bytes: output.bytes,
              filename: names.at(index) ?? DEFAULT_OUTPUT_NAME,
              provenance: this.provenanceOf(job, output),
            },
          ];
    });
  }

  /** The strictest origin among the inputs the file was made from. An answer that names none means all. */
  private provenanceOf(job: TransformJob, output: JobReplyOutput): FileProvenance | null {
    const named = (output.sources ?? []).flatMap((index) => job.sources.at(index) ?? []);
    const isTrusted = named.length > 0 && named.length === output.sources?.length;
    const used = isTrusted ? named : job.sources;
    const inherited = inheritProvenance(used.map((source) => source.provenance));
    return inherited?.origin === FileOrigin.UPLOAD ? null : inherited;
  }

  private missesOf(job: TransformJob, reply: DoneReply): TransformMiss[] {
    return (reply.missed ?? []).map(({ inputIndex, errorCode, errorParams }) => ({
      name: job.sources.at(inputIndex)?.name ?? DEFAULT_OUTPUT_NAME,
      errorCode,
      errorParams,
    }));
  }

  private async keepOne(
    job: TransformJob,
    staged: StagedOutput,
  ): Promise<KeptOutput | OutputRefusal> {
    job.signal.throwIfAborted();
    const { path, format, bytes, filename, provenance } = staged;
    const limits = verifyLimitsFrom(
      (definition) => this.settings.get(definition as never) as never,
    );
    try {
      if (bytes > MAX_FILE_SIZE) {
        throw overLimit(MAX_FILE_SIZE, bytes, 'bytes');
      }
      const file = await this.filesService.storeDerivedFile(
        {
          userId: job.request.userId,
          filename,
          mimeType: formatMime(format),
          stagedPath: path,
          sizeBytes: bytes,
          provenance,
        },
        (content) => assertOutput(content, format, this.isOpaque(job, staged), limits),
      );
      const { id: fileId, mimeType, sizeBytes } = file;
      return { fileId, filename: file.filename, mimeType, sizeBytes, format };
    } catch (error: unknown) {
      const refusal = refusalOf(error);
      if (refusal === null) {
        throw error;
      }
      this.logger.warn(`keepOne: an output was not kept — ${refusal.errorCode}`);
      return isScannerNeverReached(error) ? { ...refusal, turnedAway: true } : refusal;
    }
  }

  private isOpaque(job: TransformJob, staged: StagedOutput): boolean {
    const isLocked = job.request.ops.some(
      (op) => op.type === FileOpType.PASSWORD && op['mode'] === FilePasswordMode.ADD,
    );
    return isLocked || isArchiveEntry(job, staged);
  }

  /** Half a result is not left in the user's files. */
  private async discard(userId: string, kept: readonly KeptOutput[]): Promise<void> {
    for (const { fileId } of kept) {
      try {
        await this.filesService.deleteFile(fileId, userId);
      } catch (error: unknown) {
        const cause = error instanceof Error ? error.name : 'error';
        this.logger.error(`discard: fileId=${fileId} not removed — ${cause}`);
      }
    }
  }
}
