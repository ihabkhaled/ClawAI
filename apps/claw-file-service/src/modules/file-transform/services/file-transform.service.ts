import * as fsp from 'node:fs/promises';

import {
  enabledEngines,
  isHeavyEngine,
  jobLimitsFor,
  queueLimitsFor,
  readJobSettings,
  REQUEST_TIMEOUT_MS,
} from '@claw/shared-convert';
import { OUTPUT_VERIFY_SETTINGS } from '@claw/shared-output-verify';
import { CachedSettingsReader } from '@claw/shared-settings';
import { FileErrorCode, type FileFormat } from '@claw/shared-types';
import { createScratchDirectory, sweepScratchDirectories } from '@claw/shared-utilities';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';

import { fileSettingsRegistry } from '../../tunable-settings/settings/file.settings';
import { TRANSFORM_STAGING_PREFIX } from '../constants/file-transform.constants';
import type { FileTransformDto, FinishedTransformDto } from '../dto/file-transform.dto';
import { TransformAllowanceManager } from '../managers/transform-allowance.manager';
import { TransformJobManager } from '../managers/transform-job.manager';
import { TransformSlotsManager } from '../managers/transform-slots.manager';
import { TransformSourceManager } from '../managers/transform-source.manager';
import type {
  FileTransformCapabilities,
  FileTransformResponse,
  TransformRefusal,
  TransformResult,
  TransformSource,
} from '../types/file-transform.types';
import { engineFor } from '../utilities/find-capability.utility';
import { refuse } from '../utilities/transform-refusal.utility';

/**
 * The one way an existing file is converted or edited. chat-service plans the turn; this service
 * proves the caller's right to every source, has the isolated worker do the job, and keeps only what
 * was scanned and verified. One daily slot is taken per delivered output format, and given back
 * whenever no file came of it.
 */
@Injectable()
export class FileTransformService implements OnModuleInit {
  private readonly logger = new Logger(FileTransformService.name);

  constructor(
    private readonly sources: TransformSourceManager,
    private readonly jobs: TransformJobManager,
    private readonly slots: TransformSlotsManager,
    private readonly allowance: TransformAllowanceManager,
    private readonly settings: CachedSettingsReader,
  ) {}

  /** A crash skips the cleanup of a job; the restarted process does it before it takes a new one. */
  async onModuleInit(): Promise<void> {
    const swept = await sweepScratchDirectories(TRANSFORM_STAGING_PREFIX);
    if (swept > 0) {
      this.logger.warn(`onModuleInit: removed ${String(swept)} folder(s) a crash left behind`);
    }
  }

  capabilities(): FileTransformCapabilities {
    // The drawing and joining engines are reached through the compose route only: not offered, not waited for here.
    const engines = [...enabledEngines(this.settings)].filter((engine) => !isHeavyEngine(engine));
    const values = readJobSettings(this.settings);
    const waits = engines.map(
      (engine) =>
        queueLimitsFor(engine, values).queueWaitMs + jobLimitsFor(engine, values).timeoutMs,
    );
    return {
      engines,
      maxFormats: this.maxFormats(),
      // Every format may be a request of its own, so each one may wait for a place.
      maxWaitMsPerFormat:
        this.settings.get(fileSettingsRegistry.settings.transformMaxWaitMs) +
        Math.max(0, ...waits) +
        REQUEST_TIMEOUT_MS +
        this.settings.get(OUTPUT_VERIFY_SETTINGS.timeoutMs),
    };
  }

  async finished({ userId, ...slot }: FinishedTransformDto): Promise<{
    result: TransformResult | null;
  }> {
    return { result: await this.allowance.finished(userId, slot) };
  }

  async run(request: FileTransformDto, signal: AbortSignal): Promise<FileTransformResponse> {
    const formats = [...new Set(request.outputFormats)];
    const refuseAll = (refusal: TransformRefusal): FileTransformResponse => ({
      results: formats.map((format) => ({ format, ...refusal })),
    });
    const barred = this.tooMany(formats) ?? (await this.allowance.barred(request.userId));
    if (barred !== null) {
      return refuseAll(barred);
    }
    // Waits its turn before anything of the user's is read, stored or counted.
    const leave = await this.slots.enter(request.userId, signal);
    if (typeof leave !== 'function') {
      return refuseAll(refuse(FileErrorCode.BUSY, { reason: leave }));
    }
    try {
      const directory = await createScratchDirectory(TRANSFORM_STAGING_PREFIX);
      try {
        const loaded = await this.sources.load(request, directory);
        return loaded.ok
          ? { results: await this.makeAll(request, loaded.sources, formats, signal) }
          : refuseAll(loaded);
      } finally {
        await fsp.rm(directory, { recursive: true, force: true });
      }
    } finally {
      leave();
    }
  }

  private maxFormats(): number {
    return this.settings.get(fileSettingsRegistry.settings.transformMaxFormats);
  }

  private tooMany(formats: readonly FileFormat[]): TransformRefusal | null {
    const max = this.maxFormats();
    return formats.length > max
      ? refuse(FileErrorCode.LIMIT_EXCEEDED, { limit: 'outputFormats', got: formats.length, max })
      : null;
  }

  /** One after another: a request never takes more than one of the worker's few places. */
  private async makeAll(
    request: FileTransformDto,
    sources: readonly TransformSource[],
    formats: readonly FileFormat[],
    signal: AbortSignal,
  ): Promise<TransformResult[]> {
    const results: TransformResult[] = [];
    for (const [index, format] of formats.entries()) {
      const result = signal.aborted
        ? { format, ...refuse(FileErrorCode.TIMEOUT) }
        : await this.make(request, sources, format, index, signal);
      this.logger.log(
        `makeAll: action=${request.action} format=${format} ${result.ok ? 'ok' : result.errorCode}`,
      );
      results.push(result);
    }
    return results;
  }

  private async make(
    request: FileTransformDto,
    sources: readonly TransformSource[],
    format: FileFormat,
    index: number,
    signal: AbortSignal,
  ): Promise<TransformResult> {
    const sourceFormats = [...new Set(sources.map((source) => source.format))];
    const engine = engineFor(request, sourceFormats, format, enabledEngines(this.settings));
    if (typeof engine !== 'string') {
      return { format, ...engine };
    }
    const { reservation, userId } = request;
    const operationIndex = reservation.operationIndex + index;
    return this.allowance.run(
      {
        userId,
        reservation: { ...reservation, operationIndex },
        signal,
        make: () => this.jobs.run({ request, sources, engine, format, signal }),
      },
      format,
    );
  }
}
