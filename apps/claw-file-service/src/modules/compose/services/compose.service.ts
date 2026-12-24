import * as fsp from 'node:fs/promises';

import {
  enabledEngines,
  jobLimitsFor,
  queueLimitsFor,
  readJobSettings,
  REQUEST_TIMEOUT_MS,
} from '@claw/shared-convert';
import { OUTPUT_VERIFY_SETTINGS } from '@claw/shared-output-verify';
import { CachedSettingsReader } from '@claw/shared-settings';
import { FileAction, FileErrorCode, FileFormat } from '@claw/shared-types';
import { createScratchDirectory, sweepScratchDirectories } from '@claw/shared-utilities';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';

import type { FileTransformDto } from '../../file-transform/dto/file-transform.dto';
import { TransformReason } from '../../file-transform/enums/transform-reason.enum';
import { TransformJobManager } from '../../file-transform/managers/transform-job.manager';
import { TransformSlotsManager } from '../../file-transform/managers/transform-slots.manager';
import { TransformSourceManager } from '../../file-transform/managers/transform-source.manager';
import type {
  TransformRefusal,
  TransformResult,
  TransformSource,
} from '../../file-transform/types/file-transform.types';
import { refuse } from '../../file-transform/utilities/transform-refusal.utility';
import {
  COMPOSE_DEFAULT_OUTPUT_NAME,
  COMPOSE_SPEC_NAME,
  COMPOSE_STAGING_PREFIX,
  ENGINE_BY_KIND,
  MAX_COMPOSE_ASSETS,
} from '../constants/compose.constants';
import type { ComposeDto, ComposeStopDto } from '../dto/compose.dto';
import { ComposeSlotsManager } from '../managers/compose-slots.manager';
import { ComposeStopsManager } from '../managers/compose-stops.manager';
import { fileComposeSettings } from '../settings/compose.settings';
import type { ComposeCapabilities, ComposeResponse } from '../types/compose.types';
import { assetIdsOf } from '../utilities/spec-assets.utility';
import { waitWhile } from '../utilities/wait-while.utility';

/**
 * The one way a storyboard or an assembly of clips is made into a video. The caller sends a validated
 * spec that names stored files; this service proves the user owns every one, has the isolated worker do
 * the job, and keeps only what was scanned and verified. Short conversions go first: a render starts
 * only after the conversions that run or wait have had up to a bounded time to finish.
 *
 * What the worker receives: input 0 is the spec as JSON; every other input is one asset, named with
 * its asset id (the id of the stored file).
 */
@Injectable()
export class ComposeService implements OnModuleInit {
  private readonly logger = new Logger(ComposeService.name);

  constructor(
    private readonly sources: TransformSourceManager,
    private readonly jobs: TransformJobManager,
    private readonly slots: ComposeSlotsManager,
    private readonly stops: ComposeStopsManager,
    private readonly shortJobs: TransformSlotsManager,
    private readonly settings: CachedSettingsReader,
  ) {}

  async onModuleInit(): Promise<void> {
    const swept = await sweepScratchDirectories(COMPOSE_STAGING_PREFIX);
    if (swept > 0) {
      this.logger.warn(`onModuleInit: removed ${String(swept)} folder(s) a crash left behind`);
    }
  }

  capabilities(): ComposeCapabilities {
    const engines = [...enabledEngines(this.settings)].filter((engine) =>
      Object.values(ENGINE_BY_KIND).includes(engine),
    );
    const values = readJobSettings(this.settings);
    const waits = engines.map(
      (engine) =>
        queueLimitsFor(engine, values).queueWaitMs + jobLimitsFor(engine, values).timeoutMs,
    );
    return {
      enabled: this.settings.get(fileComposeSettings.composeEnabled) && engines.length > 0,
      engines,
      maxWaitMs:
        this.settings.get(fileComposeSettings.composeMaxWaitMs) +
        this.settings.get(fileComposeSettings.composeYieldToShortMs) +
        Math.max(0, ...waits) +
        REQUEST_TIMEOUT_MS +
        this.settings.get(OUTPUT_VERIFY_SETTINGS.timeoutMs),
    };
  }

  /** True when a render of this request was running or waiting. Nothing is kept of a stopped render. */
  stop({ userId, requestId }: ComposeStopDto): { stopped: boolean } {
    return { stopped: this.stops.stop(userId, requestId) };
  }

  async run(request: ComposeDto, callerSignal: AbortSignal): Promise<ComposeResponse> {
    if (!this.settings.get(fileComposeSettings.composeEnabled)) {
      return { result: this.failed(refuse(FileErrorCode.ENGINE_UNAVAILABLE)) };
    }
    const assetIds = assetIdsOf(request);
    if (assetIds.length > MAX_COMPOSE_ASSETS) {
      const params = { limit: 'assets', got: assetIds.length, max: MAX_COMPOSE_ASSETS };
      return { result: this.failed(refuse(FileErrorCode.LIMIT_EXCEEDED, params)) };
    }
    const started = this.stops.begin(request.userId, request.requestId, callerSignal);
    if (started === null) {
      const busy = refuse(FileErrorCode.BUSY, { reason: TransformReason.ALREADY_RUNNING });
      return { result: this.failed(busy) };
    }
    try {
      const result = await this.render(request, assetIds, started.signal);
      this.logger.log(`run: kind=${request.kind} ${result.ok ? 'ok' : result.errorCode}`);
      return { result };
    } finally {
      started.end();
    }
  }

  private async render(
    request: ComposeDto,
    assetIds: readonly string[],
    signal: AbortSignal,
  ): Promise<TransformResult> {
    const leave = await this.slots.enter(request.userId, signal);
    if (typeof leave !== 'function') {
      return this.failed(refuse(FileErrorCode.BUSY, { reason: leave }));
    }
    try {
      await waitWhile(
        () => this.shortJobs.activeCount() > 0,
        this.settings.get(fileComposeSettings.composeYieldToShortMs),
        this.settings.get(fileComposeSettings.composeYieldPollMs),
        signal,
      );
      const directory = await createScratchDirectory(COMPOSE_STAGING_PREFIX);
      try {
        const result = await this.make(request, assetIds, directory, signal);
        return signal.aborted ? this.stopped() : result;
      } finally {
        await fsp.rm(directory, { recursive: true, force: true });
      }
    } finally {
      leave();
    }
  }

  private async make(
    request: ComposeDto,
    assetIds: readonly string[],
    directory: string,
    signal: AbortSignal,
  ): Promise<TransformResult> {
    const transform = this.transformOf(request, assetIds);
    const loaded = await this.sources.load(transform, directory);
    if (!loaded.ok) {
      return this.failed(loaded);
    }
    const sources = this.named(loaded.sources, assetIds);
    return this.jobs.run({
      request: transform,
      sources,
      engine: ENGINE_BY_KIND[request.kind],
      format: FileFormat.MP4,
      signal,
    });
  }

  /** The spec first, then each asset under the id the spec uses for it. */
  private named(
    loaded: readonly TransformSource[],
    assetIds: readonly string[],
  ): TransformSource[] {
    const assets = loaded.slice(0, assetIds.length);
    const spec = loaded.slice(assetIds.length);
    return [
      ...spec.map((source) => ({ ...source, name: COMPOSE_SPEC_NAME })),
      ...assets.map((source, index) => ({ ...source, name: assetIds.at(index) ?? source.name })),
    ];
  }

  private transformOf(request: ComposeDto, assetIds: readonly string[]): FileTransformDto {
    return {
      userId: request.userId,
      reservation: { userMessageId: request.requestId, operationIndex: 0, regenerateCounter: 0 },
      action: FileAction.CREATE,
      engine: ENGINE_BY_KIND[request.kind],
      sources: assetIds.map((fileId) => ({ fileId })),
      texts: [
        { format: FileFormat.JSON, content: JSON.stringify(request.spec), name: COMPOSE_SPEC_NAME },
      ],
      outputFormats: [FileFormat.MP4],
      ops: [],
      outputName: request.outputName ?? COMPOSE_DEFAULT_OUTPUT_NAME,
      locale: request.locale,
    };
  }

  private failed(refusal: TransformRefusal): TransformResult {
    return { format: FileFormat.MP4, ...refusal };
  }

  private stopped(): TransformResult {
    return this.failed(refuse(FileErrorCode.TIMEOUT, { reason: 'stopped' }));
  }
}
