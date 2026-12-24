import {
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
  Optional,
} from '@nestjs/common';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { CachedSettingsReader } from '@claw/shared-settings';
import { FileFormat as ContractFormat } from '@claw/shared-types';
import { FileGenerationKind, FileGenerationStatus } from '../../../generated/prisma';
import { FileGenerationRepository } from '../repositories/file-generation.repository';
import { FileExecutionManager } from '../managers/file-execution.manager';
import { FileRenderManager } from '../managers/file-render.manager';
import { SourceFileClient } from '../clients/source-file.client';
import { TranslationModelClient } from '../clients/translation-model.client';
import { documentTranslationSettings, DocumentTranslator } from '../../document-translation';
import { FileGenerationEventsService } from './file-generation-events.service';
import { SharedFileOutputVerifier } from './file-output.verifier';
import { FileGenerationAllowance } from './file-generation-allowance';
import { FileGenerationJobRunner } from './file-generation-job.runner';
import { FileGenerationQueue } from './file-generation-queue';
import { FileGenerationSettings } from './file-generation-settings';
import { JobTokenHolds } from './job-token-holds';
import { FILE_GENERATION_SETTINGS } from '../constants/file-generation.settings';
import {
  FILE_OUTPUT_VERIFIER,
  FINISHED_STATUSES,
  RETRYABLE_STATUSES,
} from '../constants/file-generation-queue.constants';
import {
  type FileAllowanceFeature,
  type FileOutputVerifier,
} from '../types/file-generation-queue.types';
import { FORMAT_TO_EXTENSION } from '../../../common/constants';
import {
  EXPORT_MODEL,
  EXPORT_PROMPT,
  EXPORT_PROVIDER,
  FILE_ASSET_SWEEP_BATCH,
  FILE_ASSET_SWEEP_INTERVAL_MS,
} from '../constants/file-asset.constants';
import { cleanTitle, deriveFileIdentity, filenameBase } from '../utilities/file-identity.utility';
import {
  isAssetExpired,
  safeDownloadFilename,
  toGenerationView,
  unicodeDownloadFilename,
} from '../utilities/file-asset.utility';
import {
  type FileAssetDownload,
  type FileGenerationRecord,
  type FileGenerationView,
  type FileIdentity,
  type GenerateFileParams,
} from '../types/file-generation.types';
import { type RenderOptions } from '../types/file-render-job.types';
import { reservationEvents } from '../utilities/job-hold.utility';
import {
  contentFormatOf,
  kindOf,
  renderOptionsOf,
  specTitle,
} from '../utilities/render-kind.utility';
import { type ExportFileDto, type ListFileGenerationsQueryDto } from '../dto/generate-file.dto';
import { BusinessException } from '../../../common/errors';

@Injectable()
export class FileGenerationService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(FileGenerationService.name);

  private sweepTimer: ReturnType<typeof setInterval> | null = null;
  private readonly settings: FileGenerationSettings;
  private readonly allowance: FileGenerationAllowance;
  private readonly queue: FileGenerationQueue;

  constructor(
    private readonly repository: FileGenerationRepository,
    private readonly executionManager: FileExecutionManager,
    private readonly eventsService: FileGenerationEventsService,
    rabbitMQ: RabbitMQService,
    @Optional() settingsReader?: CachedSettingsReader,
    @Optional() @Inject(FILE_OUTPUT_VERIFIER) verifier?: FileOutputVerifier,
  ) {
    this.settings = new FileGenerationSettings(settingsReader);
    this.allowance = new FileGenerationAllowance(repository);
    const tokens = new JobTokenHolds(repository);
    const renderer = new FileRenderManager(
      executionManager,
      this.settings,
      new SourceFileClient(),
      new DocumentTranslator(new TranslationModelClient(), tokens, () =>
        this.settings.valuesOf(documentTranslationSettings),
      ),
    );
    const runner = new FileGenerationJobRunner(
      repository,
      renderer,
      executionManager,
      eventsService,
      rabbitMQ,
      this.allowance,
      verifier ?? new SharedFileOutputVerifier(this.settings),
      this.settings,
      tokens,
    );
    this.queue = new FileGenerationQueue(
      repository,
      runner,
      this.allowance,
      eventsService,
      this.settings,
      tokens,
    );
  }

  onModuleInit(): void {
    this.sweepTimer = setInterval(() => {
      void this.sweepExpiredAssets();
    }, FILE_ASSET_SWEEP_INTERVAL_MS);
    this.queue.start();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.sweepTimer !== null) {
      clearInterval(this.sweepTimer);
    }
    await this.queue.stop();
  }

  /**
   * The owner's file, streamed through this service. The id in the URL is the
   * asset's, never file-service's, and an expired asset answers 410 so the chat
   * can offer a rebuild instead of a broken download.
   */
  async openAssetForUser(
    generationId: string,
    assetId: string,
    userId: string,
    now = new Date(),
  ): Promise<FileAssetDownload> {
    const generation = await this.getByIdForUser(generationId, userId);
    const asset = await this.repository.findAsset(generationId, assetId);
    if (asset === null) {
      throw new BusinessException('File not found', 'FILE_ASSET_NOT_FOUND');
    }
    if (isAssetExpired(asset, now)) {
      throw new BusinessException(
        'This file has expired; rebuild it from the chat',
        'FILE_EXPIRED',
        HttpStatus.GONE,
      );
    }
    const extension = FORMAT_TO_EXTENSION[generation.format];
    return {
      stream: await this.executionManager.openStoredFile(asset.storageKey),
      mimeType: asset.mimeType,
      filename: safeDownloadFilename(generation.filename, extension),
      unicodeFilename: unicodeDownloadFilename(generation.filename, extension),
      sizeBytes: asset.sizeBytes,
    };
  }

  /**
   * Builds the file again from the text it was made from: free, instant and
   * identical. "Ask the AI again" is the chat's regenerate, not this.
   */
  async rebuildForUser(generationId: string, userId: string): Promise<FileGenerationRecord> {
    const generation = await this.getByIdForUser(generationId, userId);
    const { sourceFileId } = (generation.renderOptions ?? {}) as RenderOptions;
    const hasInput = (generation.content ?? '').length > 0 || sourceFileId !== undefined;
    // A translation is not free: it would call the model and spend tokens again.
    if (!hasInput || generation.kind === FileGenerationKind.TRANSLATION) {
      throw new BusinessException(
        'Nothing to rebuild this file from',
        'FILE_CONTENT_UNAVAILABLE',
        HttpStatus.CONFLICT,
      );
    }
    // Only a file that was delivered once rebuilds for free; a failed one is retried and counted.
    if (generation.status !== FileGenerationStatus.COMPLETED && generation.assets.length === 0) {
      throw this.notRetryable();
    }
    await this.assertRoomFor(userId);
    this.logger.log(`rebuildForUser: rebuilding ${generationId}`);
    if (!(await this.repository.requeue(generationId, FINISHED_STATUSES))) {
      throw this.notRetryable();
    }
    void this.queue.pump();
    return this.getById(generationId);
  }

  /** Deletes the bytes of every asset whose hour is up; keeps the rows. */
  async sweepExpiredAssets(now = new Date()): Promise<number> {
    const expired = await this.repository.findExpiredAssets(now, FILE_ASSET_SWEEP_BATCH);
    let swept = 0;
    for (const asset of expired) {
      const generation = await this.repository.findById(asset.generationId);
      try {
        if (generation !== null) {
          await this.executionManager.deleteStoredFile(asset.storageKey, generation.userId);
        }
        await this.repository.markAssetExpired(asset.id, now);
        swept += 1;
      } catch (error: unknown) {
        this.logger.warn(`sweepExpiredAssets: asset ${asset.id} - ${(error as Error).message}`);
      }
    }
    if (swept > 0) {
      this.logger.log(`sweepExpiredAssets: expired ${String(swept)} file(s)`);
    }
    return swept;
  }

  /**
   * Queues text that is already written. It is never refused for a full queue: a model was paid for
   * the text, so refusing here would lose it. The queue's own limits decide when it runs.
   *
   * One reservation is one file: a repeated request answers the job it already has. A failed job gave its reservation
   * back, so there the caller took it again and wants a new one.
   */
  async enqueueGeneration(params: GenerateFileParams): Promise<FileGenerationRecord> {
    const known = await this.jobOfReservation(params);
    if (known !== null) {
      this.logger.log(`enqueueGeneration: repeat of ${known.id}`);
      return known;
    }
    const kind = kindOf(params);
    const renderOptions = renderOptionsOf(params);
    const { description, filename, title } = this.namesOf(params, kind);
    const record = await this.repository.create(
      {
        userId: params.userId,
        threadId: params.threadId,
        userMessageId: params.userMessageId,
        assistantMessageId: params.assistantMessageId,
        prompt: params.prompt,
        content: params.content,
        format: params.format,
        kind,
        ...(renderOptions === undefined ? {} : { renderOptions }),
        filename,
        title,
        ...(description === null ? {} : { description }),
        provider: params.provider,
        model: params.model,
      },
      [
        { format: params.format, kind, filename },
        ...reservationEvents(params.reservationId, params.reservationFeature),
      ],
    );

    this.eventsService.publish({
      generationId: record.id,
      status: 'QUEUED',
      provider: record.provider,
      model: record.model,
      format: record.format,
    });

    this.logger.log(`file_generation.enqueued id=${record.id} format=${record.format}`);
    void this.queue.pump();

    return record;
  }

  async getById(id: string): Promise<FileGenerationRecord> {
    const record = await this.repository.findById(id);
    if (!record) {
      throw new BusinessException(
        'File generation not found',
        'FILE_GENERATION_NOT_FOUND',
        HttpStatus.NOT_FOUND,
      );
    }
    return record;
  }

  /** The job a reservation was used for, so a caller that lost its answer finds the file again. */
  async getByReservation(userId: string, reservationId: string): Promise<FileGenerationRecord> {
    const record = await this.repository.findByReservation(userId, reservationId);
    if (record === null) {
      throw new BusinessException(
        'File generation not found',
        'FILE_GENERATION_NOT_FOUND',
        HttpStatus.NOT_FOUND,
      );
    }
    return record;
  }

  async getByIdForUser(id: string, userId: string): Promise<FileGenerationRecord> {
    const record = await this.getById(id);
    if (record.userId !== userId) {
      throw new BusinessException(
        'File generation not found',
        'FILE_GENERATION_NOT_FOUND',
        HttpStatus.NOT_FOUND,
      );
    }
    return record;
  }

  /**
   * Turns text the user already has into a file, with no model call: the same
   * converters, owner-only download and one-hour life as a generated file.
   */
  async exportForUser(userId: string, dto: ExportFileDto): Promise<FileGenerationRecord> {
    await this.assertRoomFor(userId);
    return this.enqueueGeneration({
      userId,
      prompt: EXPORT_PROMPT,
      content: dto.content,
      format: dto.format,
      provider: EXPORT_PROVIDER,
      model: EXPORT_MODEL,
      ...(dto.title === undefined || dto.title.length === 0 ? {} : { filename: dto.title }),
    });
  }

  /** The owner's generation as a user may see it (no storage keys). */
  async getViewForUser(id: string, userId: string): Promise<FileGenerationView> {
    return toGenerationView(await this.getByIdForUser(id, userId));
  }

  async listByUser(
    userId: string,
    query: ListFileGenerationsQueryDto,
  ): Promise<{
    data: FileGenerationView[];
    meta: { total: number; page: number; limit: number; totalPages: number };
  }> {
    const [data, total] = await Promise.all([
      this.repository.findByUserId(userId, query.page, query.limit),
      this.repository.countByUserId(userId),
    ]);
    return {
      data: data.map((record) => toGenerationView(record)),
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  /** Retry for the job's owner; anyone else gets the same not-found as a missing job. */
  async retryGenerationForUser(
    generationId: string,
    userId: string,
  ): Promise<FileGenerationRecord> {
    await this.getByIdForUser(generationId, userId);
    return this.retryGeneration(generationId);
  }

  /** Only a failed job runs again, a bounded number of times. */
  async retryGeneration(generationId: string): Promise<FileGenerationRecord> {
    // Counted, and its holds read, before the status is read: a retry that is already counted is then seen running, so two
    // clicks on one failure always reserve under the same key.
    const retries = await this.repository.countFlaggedEvents(generationId, 'retried');
    const holds = await this.allowance.open(generationId);
    const generation = await this.getById(generationId);
    if (!RETRYABLE_STATUSES.includes(generation.status)) {
      throw this.notRetryable();
    }
    if (retries >= this.settings.get(FILE_GENERATION_SETTINGS.maxRetries)) {
      throw new BusinessException(
        'This file has been retried too many times; ask for it again in the chat',
        'FILE_RETRY_LIMIT',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    await this.assertRoomFor(generation.userId);
    const hold = await this.allowance.reserveForRetry(
      generationId,
      generation.userId,
      retries + 1,
      holds,
    );
    if (!hold.allowed) {
      const { used, limit, window } = hold;
      throw new BusinessException(
        'Your file allowance is used up',
        'FILE_ALLOWANCE_EXHAUSTED',
        HttpStatus.TOO_MANY_REQUESTS,
        { used, limit, window },
      );
    }
    if (!(await this.requeueRetry(generationId, hold.reservationId, hold.feature))) {
      throw this.notRetryable();
    }
    this.logger.log(`file_generation.retried id=${generationId}`);
    void this.queue.pump();
    return this.getById(generationId);
  }

  private async jobOfReservation({
    reservationId,
    userId,
  }: GenerateFileParams): Promise<FileGenerationRecord | null> {
    const known =
      reservationId === undefined
        ? null
        : await this.repository.findByReservation(userId, reservationId);
    return known === null || RETRYABLE_STATUSES.includes(known.status) ? null : known;
  }

  /** The retry and its hold are written together, or the slot goes back. */
  private async requeueRetry(
    id: string,
    reservationId: string | null,
    feature?: FileAllowanceFeature,
  ): Promise<boolean> {
    let queued = false;
    try {
      queued = await this.repository.requeue(id, RETRYABLE_STATUSES, [
        { retried: true },
        ...reservationEvents(reservationId ?? undefined, feature),
      ]);
    } finally {
      if (!queued && reservationId !== null) {
        await this.allowance.releaseUnused(id, reservationId);
      }
    }
    return queued;
  }

  private namesOf(
    params: GenerateFileParams,
    kind: FileGenerationKind,
  ): { title: string; filename: string; description: string | null } {
    const { description, filenameBase: base, title } = this.identityOf(params, kind);
    // An export's title is the user's; it is cleaned like any other name.
    const requested = cleanTitle(
      params.filename ?? (kind === FileGenerationKind.DOCUMENT ? '' : specTitle(params.content)),
    );
    const extension = FORMAT_TO_EXTENSION[params.format];
    return requested === ''
      ? { title, filename: `${base}.${extension}`, description }
      : { title: requested, filename: `${filenameBase(requested)}.${extension}`, description };
  }

  /** Only Markdown names a file by its heading; a spec, a manifest or a cue list does not. */
  private identityOf(params: GenerateFileParams, kind: FileGenerationKind): FileIdentity {
    if (kind === FileGenerationKind.DOCUMENT) {
      return deriveFileIdentity(params.content, params.prompt, params.format);
    }
    const isText =
      kind === FileGenerationKind.NICHE && contentFormatOf(params) === ContractFormat.MD;
    return deriveFileIdentity(isText ? params.content : '', params.prompt, 'MD');
  }

  private async assertRoomFor(userId: string): Promise<void> {
    const limit = this.settings.get(FILE_GENERATION_SETTINGS.maxActiveJobsPerUser);
    if ((await this.repository.countActiveByUser(userId)) >= limit) {
      throw new BusinessException(
        `You already have ${String(limit)} files being made; wait for one to finish`,
        'FILE_GENERATION_BUSY',
        HttpStatus.TOO_MANY_REQUESTS,
        { limit },
      );
    }
  }

  private notRetryable(): BusinessException {
    return new BusinessException(
      'This file cannot be run again right now',
      'FILE_GENERATION_NOT_RETRYABLE',
      HttpStatus.CONFLICT,
    );
  }
}
