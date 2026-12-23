import { Logger } from '@nestjs/common';
import { type RabbitMQService } from '@claw/shared-rabbitmq';

import { FileErrorCode } from '@claw/shared-types';

import { FileGenerationKind, FileGenerationStatus } from '../../../generated/prisma';
import { FORMAT_TO_MIME_TYPE } from '../../../common/constants';
import { FILE_GENERATION_SETTINGS } from '../constants/file-generation.settings';
import { FileJobError } from '../errors/file-job.error';
import { type FileExecutionManager } from '../managers/file-execution.manager';
import { type FileRenderManager } from '../managers/file-render.manager';
import { type FileGenerationRepository } from '../repositories/file-generation.repository';
import {
  type FileOutputVerifier,
  type FileVerificationResult,
} from '../types/file-generation-queue.types';
import {
  type FileGenerationAssetRecord,
  type FileGenerationRecord,
} from '../types/file-generation.types';
import { type RenderedFile } from '../types/file-render-job.types';
import { fileAssetDownloadPath } from '../utilities/file-asset.utility';
import { describeGenerationFailure } from '../utilities/generation-failure.utility';
import { FileVerificationError, withJobTimeout } from '../utilities/job-timeout.utility';
import { type FileGenerationAllowance } from './file-generation-allowance';
import { type FileGenerationEventsService } from './file-generation-events.service';
import { type FileGenerationSettings } from './file-generation-settings';
import { type JobTokenHolds } from './job-token-holds';

/** Runs one claimed job: build, verify, store, then report and settle. */
export class FileGenerationJobRunner {
  private readonly logger = new Logger(FileGenerationJobRunner.name);

  constructor(
    private readonly repository: FileGenerationRepository,
    private readonly renderer: Pick<FileRenderManager, 'render'>,
    private readonly executionManager: FileExecutionManager,
    private readonly eventsService: FileGenerationEventsService,
    private readonly rabbitMQ: RabbitMQService,
    private readonly allowance: FileGenerationAllowance,
    private readonly verifier: FileOutputVerifier,
    private readonly settings: FileGenerationSettings,
    private readonly tokens: Pick<JobTokenHolds, 'track'>,
  ) {}

  /**
   * Never rejects: every failure ends on the job row. `attempt` is the claim's `startedAt`; `stop` aborts when the
   * server hands the job back.
   */
  async run(generationId: string, attempt: Date, stop: AbortSignal): Promise<void> {
    let generation: FileGenerationRecord | null = null;
    try {
      generation = await this.repository.findById(generationId);
      if (generation === null) {
        return;
      }
      await this.announce(generation, FileGenerationStatus.STARTING);
      const job = generation;
      await withJobTimeout(
        (signal) => this.execute(job, attempt, AbortSignal.any([signal, stop])),
        this.settings.jobLimitMs(job.kind),
      );
    } catch (error: unknown) {
      await this.fail(generationId, generation, attempt, error).catch((failure: unknown) => {
        // The row stays running; the stuck-job sweep takes it.
        this.logger.error(`run: could not record failure ${generationId}: ${String(failure)}`);
      });
    }
  }

  private async execute(
    generation: FileGenerationRecord,
    attempt: Date,
    signal: AbortSignal,
  ): Promise<void> {
    if (!(await this.advance(generation, attempt, FileGenerationStatus.CONVERTING))) {
      return;
    }
    // Its own limit, so a file that never finishes does not also use up the time kept for saving.
    const rendered = await withJobTimeout(
      (limit) => this.render(generation, attempt, AbortSignal.any([signal, limit])),
      this.settings.buildLimitMs(generation.kind),
    );
    const { buffer } = rendered;
    await this.verify(generation, buffer);
    if (!(await this.advance(generation, attempt, FileGenerationStatus.FINALIZING))) {
      return;
    }
    const ttlMs = this.settings.get(FILE_GENERATION_SETTINGS.assetTtlMinutes) * 60_000;
    const expiresAt = new Date(Date.now() + ttlMs);
    const fileId = await this.executionManager.storeFile({
      userId: generation.userId,
      filename: generation.filename ?? this.executionManager.generateFilename(generation.format),
      format: generation.format,
      buffer,
      expiresAt,
      // One attempt makes one file; the next attempt or a rebuild makes its own.
      idempotencyKey: `filegen:${generation.id}:${String(attempt.getTime())}`,
      limits: this.settings.storeLimits(),
      signal,
    });
    let asset: FileGenerationAssetRecord;
    try {
      asset = await this.createAsset(generation, fileId, buffer.length, expiresAt);
    } catch (error: unknown) {
      await this.discard(generation, fileId);
      throw error;
    }
    const completed = await this.repository.transitionAttempt(
      generation.id,
      attempt,
      FileGenerationStatus.COMPLETED,
      {
        completedAt: new Date(),
        latencyMs: Date.now() - generation.createdAt.getTime(),
        lossNotes: [...(rendered.lossNotes ?? [])],
        ...(rendered.info === undefined ? {} : { resultInfo: { ...rendered.info } }),
      },
    );
    if (!completed) {
      // The job was failed or taken over while this attempt was still working.
      await this.repository.deleteAsset(asset.id);
      await this.discard(generation, fileId);
      return;
    }
    await this.allowance.settle(generation.id, 'CONSUME');
    await this.publishCompletion(generation, fileId, asset, rendered);
    this.logger.log(`file_generation.completed id=${generation.id} format=${generation.format}`);
  }

  /** Only a translation spends tokens; its reservation is kept on the job's log while it runs. */
  private async render(
    generation: FileGenerationRecord,
    attempt: Date,
    signal: AbortSignal,
  ): Promise<RenderedFile> {
    const work = async (): Promise<RenderedFile> =>
      this.renderer.render(generation, attempt, signal);
    return generation.kind === FileGenerationKind.TRANSLATION
      ? this.tokens.track(generation, attempt, work)
      : work();
  }

  private async verify(generation: FileGenerationRecord, buffer: Buffer): Promise<void> {
    if (buffer.length === 0) {
      throw new FileVerificationError(FileErrorCode.VERIFY_FAILED);
    }
    if (!this.settings.get(FILE_GENERATION_SETTINGS.verifyOutput)) {
      return;
    }
    const verdict = await this.verifier
      .verify({
        buffer,
        format: generation.format,
        kind: generation.kind,
        prompt: generation.prompt,
        provider: generation.provider,
      })
      .catch((error: unknown): FileVerificationResult => {
        this.logger.warn(`verify: ${generation.id} - ${String(error)}`);
        return { ok: false, code: FileErrorCode.VERIFY_FAILED, params: {} };
      });
    if (!verdict.ok) {
      throw new FileVerificationError(verdict.code, verdict.params);
    }
  }

  private async createAsset(
    generation: FileGenerationRecord,
    fileId: string,
    sizeBytes: number,
    expiresAt: Date,
  ): Promise<FileGenerationAssetRecord> {
    const created = await this.repository.createAsset({
      generationId: generation.id,
      storageKey: fileId,
      url: '',
      downloadUrl: '',
      mimeType: FORMAT_TO_MIME_TYPE[generation.format],
      sizeBytes,
      expiresAt,
    });
    // The browser only ever sees this path: it names the asset, not the
    // stored file, and the controller checks the owner on every download.
    return this.repository.setAssetUrls(
      created.id,
      fileAssetDownloadPath(generation.id, created.id),
    );
  }

  private async discard(generation: FileGenerationRecord, fileId: string): Promise<void> {
    try {
      await this.executionManager.deleteStoredFile(fileId, generation.userId);
    } catch (error: unknown) {
      this.logger.warn(`discard: ${generation.id} - ${String(error)}`);
    }
  }

  private async publishCompletion(
    generation: FileGenerationRecord,
    fileId: string,
    asset: FileGenerationAssetRecord,
    { lossNotes = [] }: RenderedFile,
  ): Promise<void> {
    const assetSummary = {
      id: asset.id,
      url: asset.url,
      downloadUrl: asset.downloadUrl,
      mimeType: asset.mimeType,
      sizeBytes: asset.sizeBytes,
      // The chat shows "available for N min" from these the moment the file lands.
      expiresAt: asset.expiresAt?.toISOString() ?? null,
      expiredAt: null,
      createdAt: asset.createdAt.toISOString(),
    };

    await this.repository.createEvent({
      generationId: generation.id,
      status: 'COMPLETED',
      payloadJson: { assets: [assetSummary] },
    });

    this.eventsService.publish({
      generationId: generation.id,
      status: 'COMPLETED',
      provider: generation.provider,
      model: generation.model,
      format: generation.format,
      lossNotes,
      assets: [assetSummary],
    });

    void this.rabbitMQ.publish('file.generated', {
      generationId: generation.id,
      userId: generation.userId,
      threadId: generation.threadId,
      format: generation.format,
      fileId,
    });
  }

  private async fail(
    generationId: string,
    generation: FileGenerationRecord | null,
    attempt: Date,
    error: unknown,
  ): Promise<void> {
    const errorMsg = error instanceof Error ? error.message : 'Unknown error';
    this.logger.error(`file_generation.failed id=${generationId}: ${errorMsg}`);
    const failure = describeGenerationFailure(error);
    const holds = await this.allowance.open(generationId);
    const failed = await this.repository.transitionAttempt(
      generationId,
      attempt,
      FileGenerationStatus.FAILED,
      {
        errorCode: failure.code,
        errorMessage: failure.message,
        errorParams: failure.params ?? {},
        ...(failure.info === undefined ? {} : { resultInfo: { ...failure.info } }),
        completedAt: new Date(),
      },
    );
    if (!failed) {
      return;
    }
    // Only the translator answers BUSY, before it opens the file; and only a save whose scanner was away in every try
    // ends in this error. A scanner that failed on the file ends in the HTTP error.
    const isTurnedAway =
      error instanceof FileJobError &&
      (error.code === FileErrorCode.BUSY || error.code === FileErrorCode.SCANNER_UNAVAILABLE);
    await this.allowance.settle(generationId, 'RELEASE', holds, isTurnedAway, failure.code);
    this.eventsService.publish({
      generationId,
      status: 'FAILED',
      provider: generation?.provider,
      model: generation?.model,
      errorCode: failure.code,
      errorMessage: failure.message,
      errorParams: failure.params ?? {},
    });
  }

  private async advance(
    generation: FileGenerationRecord,
    attempt: Date,
    status: FileGenerationStatus,
  ): Promise<boolean> {
    const held = await this.repository.transitionAttempt(generation.id, attempt, status);
    if (held) {
      await this.announce(generation, status);
    }
    return held;
  }

  private async announce(
    generation: FileGenerationRecord,
    status: FileGenerationStatus,
  ): Promise<void> {
    await this.repository.createEvent({ generationId: generation.id, status });
    this.eventsService.publish({
      generationId: generation.id,
      status,
      provider: generation.provider,
      model: generation.model,
      format: generation.format,
    });
  }
}
