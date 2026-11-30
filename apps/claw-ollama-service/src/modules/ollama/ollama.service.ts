import { Injectable, Logger, type MessageEvent, OnModuleInit } from '@nestjs/common';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { EventPattern } from '@claw/shared-types';
import { map, Observable } from 'rxjs';
import {
  LocalModelRole,
  type ModelCatalogEntry,
  type PullJob,
  PullJobStatus,
  type RuntimeConfig,
  type RuntimeType,
} from '../../generated/prisma';
import { BusinessException, EntityNotFoundException } from '../../common/errors';
import { ModelCapability } from '../../common/enums/model-capability.enum';
import { type PaginatedResult } from '../../common/types';
import { LocalModelsRepository } from './repositories/local-models.repository';
import { RuntimeConfigsRepository } from './repositories/runtime-configs.repository';
import { ModelCatalogRepository } from './repositories/model-catalog.repository';
import { PullJobsRepository } from './repositories/pull-jobs.repository';
import { OllamaManager } from './managers/ollama.manager';
import { CatalogRemoteMetadataService } from './services/catalog-remote-metadata.service';
import { type PullModelDto } from './dto/pull-model.dto';
import { type AssignRoleDto } from './dto/assign-role.dto';
import { type GenerateDto } from './dto/generate.dto';
import { type ChatDto } from './dto/chat.dto';
import { type ChatResponse } from './types/ollama-chat.types';
import { type ListModelsQueryDto } from './dto/list-models-query.dto';
import { type ListCatalogQueryDto } from './dto/list-catalog-query.dto';
import {
  type GenerateResponse,
  type LocalModel,
  type LocalModelRoleAssignment,
  type RuntimeHealth,
} from './types/ollama.types';
import type { CatalogEntryWithInstallStatus, InstalledModelInfo } from './types/catalog.types';
import { PULL_JOBS_RECENT_LIMIT, SSE_EVENT_PULL_PROGRESS } from './constants/catalog.constants';
import { enrichCatalogEntryReference } from './utilities/catalog-reference.utility';
import { DEFAULT_ROUTER_MODEL } from './constants/default-models.constants';

@Injectable()
export class OllamaService implements OnModuleInit {
  private readonly logger = new Logger(OllamaService.name);

  constructor(
    private readonly localModelsRepository: LocalModelsRepository,
    private readonly runtimeConfigsRepository: RuntimeConfigsRepository,
    private readonly modelCatalogRepository: ModelCatalogRepository,
    private readonly pullJobsRepository: PullJobsRepository,
    private readonly ollamaManager: OllamaManager,
    private readonly rabbitMQService: RabbitMQService,
    private readonly catalogRemoteMetadataService: CatalogRemoteMetadataService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.syncModelsFromRuntime();
    await this.ensureDefaultRouterModel();
  }

  /** Sync installed models from Ollama runtime into the database on startup.
   *
   *  Retries a handful of times with backoff because on a `claw.sh up` cold
   *  start the ollama-service container may boot before the `ollama` host
   *  entry is published into Docker DNS — the first call fails with
   *  EAI_AGAIN. Without retries, the local_models table stays empty
   *  forever, `LocalModelSelectionService` then can't resolve a default
   *  chat model, and AUTO routing falls through to a literal "AUTO" model
   *  name that Ollama rejects with 502.
   */
  private async syncModelsFromRuntime(): Promise<void> {
    const attempts = 8;
    const baseDelayMs = 2000;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        const runtimeModels = await this.ollamaManager.syncFromRuntime();
        this.logger.log(`Synced ${String(runtimeModels)} models from Ollama runtime`);
        return;
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Unknown error';
        if (attempt === attempts) {
          this.logger.warn(
            `Failed to sync models from Ollama runtime after ${String(attempts)} attempts: ${msg}`,
          );
          return;
        }
        const wait = baseDelayMs * attempt;
        this.logger.warn(
          `Sync attempt ${String(attempt)}/${String(attempts)} failed (${msg}) — retrying in ${String(wait)}ms`,
        );
        await new Promise<void>((resolve) => setTimeout(resolve, wait));
      }
    }
  }

  async getModels(query: ListModelsQueryDto): Promise<PaginatedResult<LocalModel>> {
    const filters = {
      runtime: query.runtime,
      isInstalled: query.isInstalled,
    };

    const [models, total] = await Promise.all([
      this.localModelsRepository.findAll(filters, query.page, query.limit),
      this.localModelsRepository.countAll(filters),
    ]);

    return {
      data: models,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async pullModel(dto: PullModelDto): Promise<LocalModel> {
    this.logger.log(`pullModel: pulling model ${dto.modelName} runtime=${dto.runtime}`);
    const model = await this.ollamaManager.pullModel(dto.modelName, dto.runtime);
    this.logger.log(`pullModel: completed pulling ${dto.modelName} id=${model.id}`);

    void this.rabbitMQService.publish(EventPattern.CONNECTOR_SYNCED, {
      runtime: dto.runtime,
      modelName: dto.modelName,
      modelId: model.id,
      timestamp: new Date().toISOString(),
    });

    return model;
  }

  async assignRole(dto: AssignRoleDto): Promise<LocalModelRoleAssignment> {
    this.logger.log(`assignRole: assigning role=${dto.role} to model ${dto.modelId}`);
    const model = await this.localModelsRepository.findById(dto.modelId);
    if (!model) {
      throw new EntityNotFoundException('LocalModel', dto.modelId);
    }
    const fullName = `${model.name}:${model.tag}`;
    if (fullName === DEFAULT_ROUTER_MODEL && dto.role !== ('ROUTER' as LocalModelRole)) {
      throw new BusinessException(
        `Model ${fullName} is reserved for router-only use`,
        'ROUTER_ONLY_MODEL',
      );
    }

    const assignment = await this.ollamaManager.assignRole(dto.modelId, dto.role);
    if (fullName === DEFAULT_ROUTER_MODEL) {
      await this.ollamaManager.clearOtherRolesForModel(dto.modelId, 'ROUTER' as LocalModelRole);
    }

    void this.rabbitMQService.publish(EventPattern.CONNECTOR_UPDATED, {
      modelId: dto.modelId,
      role: dto.role,
      timestamp: new Date().toISOString(),
    });

    return assignment;
  }

  async generate(dto: GenerateDto, signal?: AbortSignal): Promise<GenerateResponse> {
    this.logger.debug(
      `generate: generating with model=${dto.model} stream=${String(dto.stream ?? false)}`,
    );
    return this.ollamaManager.generate(
      {
        model: dto.model,
        prompt: dto.prompt,
        stream: dto.stream,
        think: dto.think,
        images: dto.images,
        options: dto.options,
        keepAlive: dto.keepAlive ?? dto.keep_alive,
      },
      signal,
    );
  }

  async chat(dto: ChatDto, signal?: AbortSignal): Promise<ChatResponse> {
    this.logger.debug(
      `chat: model=${dto.model} messages=${String(dto.messages.length)} tools=${String(dto.tools?.length ?? 0)}`,
    );
    return this.ollamaManager.chat(
      {
        model: dto.model,
        messages: dto.messages,
        stream: dto.stream,
        think: dto.think,
        tools: dto.tools,
        options: dto.options,
        format: dto.format,
        keepAlive: dto.keepAlive ?? dto.keep_alive,
      },
      signal,
    );
  }

  async checkHealth(runtime: string): Promise<RuntimeHealth> {
    this.logger.debug(`checkHealth: checking runtime=${runtime}`);
    return this.ollamaManager.checkRuntimeHealth(runtime as RuntimeType);
  }

  async getRuntimes(): Promise<RuntimeConfig[]> {
    return this.runtimeConfigsRepository.findAll();
  }

  async getCatalog(
    query: ListCatalogQueryDto,
  ): Promise<PaginatedResult<CatalogEntryWithInstallStatus>> {
    const onlySearchBrowser = query.capability === ModelCapability.SEARCH_BROWSER;
    const filters = {
      category: query.category,
      runtime: query.runtime,
      downloadStatus: query.downloadStatus,
      search: query.search,
      capability: onlySearchBrowser ? undefined : query.capability,
      onlySearchBrowser,
      searchBrowserMinScore: onlySearchBrowser ? (query.minScore ?? 0.5) : query.minScore,
    };

    const [entries, total] = await Promise.all([
      this.modelCatalogRepository.findAll(filters, query.page, query.limit),
      this.modelCatalogRepository.countAll(filters),
    ]);

    const enriched = await this.enrichCatalogEntries(entries);

    return {
      data: enriched,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async getCatalogEntry(id: string): Promise<CatalogEntryWithInstallStatus> {
    const entry = await this.modelCatalogRepository.findById(id);
    if (!entry) {
      throw new EntityNotFoundException('ModelCatalogEntry', id);
    }
    const [enriched] = await this.enrichCatalogEntries([entry]);
    return enriched as CatalogEntryWithInstallStatus;
  }

  async pullFromCatalog(catalogId: string): Promise<{ pullJobId: string }> {
    const entry = await this.modelCatalogRepository.findById(catalogId);
    if (!entry) {
      throw new EntityNotFoundException('ModelCatalogEntry', catalogId);
    }
    const metadata = await this.catalogRemoteMetadataService.getMetadata(entry);
    await this.syncCatalogSourceUrl(entry, metadata.sourceUrl);
    if (!metadata.isDownloadable || metadata.resolvedOllamaName === null) {
      throw new BusinessException(
        `Model ${entry.displayName} is not downloadable from the Ollama registry`,
        'MODEL_NOT_DOWNLOADABLE',
      );
    }
    this.logger.log(`pullFromCatalog: starting pull for catalog entry ${catalogId}`);
    return this.ollamaManager.pullModelFromCatalog(entry, metadata.resolvedOllamaName);
  }

  async getPullJobs(): Promise<PullJob[]> {
    return this.pullJobsRepository.findRecent(PULL_JOBS_RECENT_LIMIT);
  }

  getPullJobProgress(pullJobId: string): Observable<MessageEvent> {
    const subject = this.ollamaManager.getPullProgressSubject(pullJobId);
    if (!subject) {
      throw new BusinessException('No active pull job found with this ID', 'PULL_JOB_NOT_FOUND');
    }

    return subject.asObservable().pipe(
      map((event): MessageEvent => ({
        type: SSE_EVENT_PULL_PROGRESS,
        data: JSON.stringify(event),
      })),
    );
  }

  async cancelPullJob(pullJobId: string): Promise<PullJob> {
    const job = await this.pullJobsRepository.findById(pullJobId);
    if (!job) {
      throw new EntityNotFoundException('PullJob', pullJobId);
    }

    this.logger.log(`cancelPullJob: cancelling pull job ${pullJobId}`);
    return this.pullJobsRepository.update(pullJobId, {
      status: PullJobStatus.FAILED,
      errorMessage: 'Cancelled by user',
      completedAt: new Date(),
    });
  }

  async getInstalledModelsWithDetails(): Promise<InstalledModelInfo[]> {
    const models = await this.localModelsRepository.findAllInstalledWithRoles();
    return this.mapToInstalledModelInfo(models);
  }

  private mapToInstalledModelInfo(
    models: (LocalModel & { roles?: { role: string }[] })[],
  ): InstalledModelInfo[] {
    return models.map((model) => ({
      id: model.id,
      name: model.name,
      tag: model.tag,
      category: model.category ?? null,
      roles: (model.roles ?? []).map((r) => r.role),
      capabilities: [],
      parameterCount: model.parameters,
      sizeBytes: model.sizeBytes,
    }));
  }

  private async enrichCatalogEntries(
    entries: ModelCatalogEntry[],
  ): Promise<CatalogEntryWithInstallStatus[]> {
    const installed = await this.localModelsRepository.findAllInstalled();
    // Key by "name:tag" — this is what Ollama returns after pulling (runtime is always OLLAMA here)
    const installedMap = new Map(installed.map((m) => [`${m.name}:${m.tag}`, m]));

    return Promise.all(entries.map((entry) => this.enrichCatalogEntry(entry, installedMap)));
  }

  private async enrichCatalogEntry(
    entry: ModelCatalogEntry,
    installedMap: Map<string, LocalModel>,
  ): Promise<CatalogEntryWithInstallStatus> {
    const metadata = await this.catalogRemoteMetadataService.getMetadata(entry);
    await this.syncCatalogSourceUrl(entry, metadata.sourceUrl);
    const catalogModelKey = entry.ollamaName ?? `${entry.name}:${entry.tag}`;
    const ollamaKey = metadata.resolvedOllamaName ?? catalogModelKey;
    const installedModel = this.findInstalledModel(installedMap, ollamaKey);
    const pullJob = await this.findRelevantPullJob(ollamaKey, catalogModelKey);
    return this.buildEnrichedEntry(entry, metadata, installedModel, pullJob);
  }

  private buildEnrichedEntry(
    entry: ModelCatalogEntry,
    metadata: {
      sourceUrl: string | null;
      sizeBytes: bigint | null;
      isAvailable: boolean;
      isDownloadable: boolean;
      availabilityError: string | null;
    },
    installedModel: LocalModel | null,
    pullJob: PullJob | null,
  ): CatalogEntryWithInstallStatus {
    return {
      ...entry,
      sourceUrl: metadata.sourceUrl ?? enrichCatalogEntryReference(entry).sourceUrl,
      sizeBytes: metadata.sizeBytes ?? installedModel?.sizeBytes ?? null,
      isAvailable: metadata.isAvailable,
      isDownloadable: metadata.isDownloadable,
      availabilityError: metadata.availabilityError,
      isInstalled: installedModel !== null,
      installedModelId: installedModel?.id ?? null,
      pullJobStatus: pullJob?.status ?? null,
    };
  }

  private findInstalledModel(
    installedMap: Map<string, LocalModel>,
    ollamaKey: string,
  ): LocalModel | null {
    const direct = installedMap.get(ollamaKey);
    if (direct) {
      return direct;
    }
    if (!ollamaKey.includes(':')) {
      return installedMap.get(`${ollamaKey}:latest`) ?? null;
    }
    return null;
  }

  private async findRelevantPullJob(
    ollamaKey: string,
    catalogModelKey: string,
  ): Promise<PullJob | null> {
    const direct = await this.pullJobsRepository.findLatestByModelName(ollamaKey);
    return direct || ollamaKey === catalogModelKey
      ? direct
      : this.pullJobsRepository.findLatestByModelName(catalogModelKey);
  }

  private async syncCatalogSourceUrl(
    entry: ModelCatalogEntry,
    sourceUrl: string | null,
  ): Promise<void> {
    if (sourceUrl === null || sourceUrl === entry.sourceUrl) {
      return;
    }

    await this.modelCatalogRepository.updateSourceUrlIfChanged(entry.id, sourceUrl);
  }

  async deleteModel(modelId: string): Promise<void> {
    const model = await this.localModelsRepository.findById(modelId);
    if (!model) {
      throw new EntityNotFoundException('LocalModel', modelId);
    }
    const fullName = `${model.name}:${model.tag}`;
    if (fullName === DEFAULT_ROUTER_MODEL) {
      throw new BusinessException(
        `Model ${fullName} is reserved for AUTO routing and cannot be deleted`,
        'ROUTER_MODEL_NOT_DELETABLE',
      );
    }

    this.logger.log(`deleteModel: deleting model ${fullName} id=${modelId}`);
    await this.ollamaManager.deleteModel(modelId);
    await this.pullJobsRepository.deleteByModelName(fullName);
    this.logger.log(`deleteModel: cleaned up pull jobs for ${fullName}`);

    void this.rabbitMQService.publish(EventPattern.CONNECTOR_UPDATED, {
      action: 'MODEL_DELETED',
      modelId,
      modelName: `${model.name}:${model.tag}`,
      timestamp: new Date().toISOString(),
    });
  }

  async getRouterModelName(): Promise<string | null> {
    const assignment = await this.ollamaManager.getModelForRole('ROUTER' as LocalModelRole);
    if (!assignment) {
      const fallback = await this.findDefaultRouterModel();
      return fallback ? `${fallback.name}:${fallback.tag}` : null;
    }
    const model = await this.localModelsRepository.findById(assignment.modelId);
    if (model) {
      return `${model.name}:${model.tag}`;
    }
    const fallback = await this.findDefaultRouterModel();
    return fallback ? `${fallback.name}:${fallback.tag}` : null;
  }

  private async ensureDefaultRouterModel(): Promise<void> {
    const defaultRouterModel = await this.findDefaultRouterModel();
    if (!defaultRouterModel) {
      this.logger.warn(`Default router model ${DEFAULT_ROUTER_MODEL} is not installed`);
      return;
    }

    const currentAssignment = await this.ollamaManager.getModelForRole('ROUTER' as LocalModelRole);
    if (currentAssignment?.modelId === defaultRouterModel.id) {
      return;
    }

    this.logger.log(
      `ensureDefaultRouterModel: assigning ROUTER to ${defaultRouterModel.name}:${defaultRouterModel.tag}`,
    );
    await this.ollamaManager.assignRole(defaultRouterModel.id, 'ROUTER' as LocalModelRole);
    await this.ollamaManager.clearOtherRolesForModel(
      defaultRouterModel.id,
      'ROUTER' as LocalModelRole,
    );
  }

  private async findDefaultRouterModel(): Promise<LocalModel | null> {
    const models = await this.localModelsRepository.findAllInstalled();
    const [defaultName, defaultTag] = DEFAULT_ROUTER_MODEL.split(':');
    return !defaultName || !defaultTag
      ? null
      : (models.find((model) => model.name === defaultName && model.tag === defaultTag) ?? null);
  }
}
