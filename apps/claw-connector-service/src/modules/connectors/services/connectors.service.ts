import { Injectable, Logger, type OnApplicationBootstrap, Optional } from '@nestjs/common';
import { expandExposurePairs, requestedPairsMatching } from '../utilities/exposure-pair.utility';
import { RabbitMQService, StructuredLogger } from '@claw/shared-rabbitmq';
import { EventPattern, LogLevel, type ModelBehaviorProbeResult } from '@claw/shared-types';
import {
  type Connector,
  type ConnectorAuthType,
  type ConnectorModel,
  ConnectorProvider,
  type ConnectorProviderDefinition,
  type ModelKind,
} from '../../../generated/prisma';
import { AppConfig } from '../../../app/config/app.config';
import { encrypt } from '../../../common/utilities';
import { serializeGatewayHeaders } from '../utilities/gateway-headers.utility';
import { BusinessException, EntityNotFoundException } from '../../../common/errors';
import { type PaginatedResult } from '../../../common/types';
import { ConnectorsRepository } from '../repositories/connectors.repository';
import { ConnectorModelsRepository } from '../repositories/connector-models.repository';
import { ConnectorsManager } from '../managers/connectors.manager';
import { type CreateConnectorDto } from '../dto/create-connector.dto';
import { type UpdateConnectorDto } from '../dto/update-connector.dto';
import { type ListConnectorsQueryDto } from '../dto/list-connectors-query.dto';
import {
  type AvailableModelEntry,
  type ConnectorConfigResult,
  type ConnectorHealthSnapshotResult,
  type ConnectorPaygPolicyResult,
  type ConnectorWithModels,
  type HealthCheckResult,
  type NotInPickerModel,
  type SyncModelsResult,
} from '../types/connectors.types';
import { paygDefaultForProvider, rollUpPaygPolicy } from '../utilities/payg-policy.utility';
import { isPickerKind } from '../utilities/picker-kind.utility';
import { snapshotMediaOutputFields } from '../utilities/snapshot-media-output.utility';
import { formatModelDisplayName } from '../utilities/model-display-name.utility';
import { ProviderDefinitionsService } from './provider-definitions.service';

@Injectable()
export class ConnectorsService implements OnApplicationBootstrap {
  private readonly logger = new Logger(ConnectorsService.name);
  private readonly structuredLogger: StructuredLogger;

  constructor(
    private readonly connectorsRepository: ConnectorsRepository,
    private readonly connectorModelsRepository: ConnectorModelsRepository,
    private readonly connectorsManager: ConnectorsManager,
    private readonly rabbitMQService: RabbitMQService,
    @Optional() private readonly providerDefinitionsService?: ProviderDefinitionsService,
  ) {
    this.structuredLogger = new StructuredLogger(
      this.rabbitMQService,
      'connector-service',
      EventPattern.LOG_SERVER,
      ConnectorsService.name,
    );
  }

  async onApplicationBootstrap(): Promise<void> {
    const connectors = await this.connectorsRepository.findEnabled();
    const cloudConnectors = connectors.filter(
      ({ provider }) =>
        provider !== ConnectorProvider.OLLAMA && provider !== ConnectorProvider.LLAMACPP,
    );

    this.logger.log(
      `onApplicationBootstrap: checking ${String(cloudConnectors.length)} enabled cloud connectors`,
    );
    const results = await Promise.allSettled(
      cloudConnectors.map(async (connector) => {
        const result = await this.connectorsManager.testConnector(connector);
        await this.publishHealthResult(connector, result);
      }),
    );
    const failed = results.filter(({ status }) => status === 'rejected').length;
    if (failed > 0) {
      this.logger.warn(
        `onApplicationBootstrap: ${String(failed)} cloud connector health checks failed`,
      );
    }
  }

  async getHealthSnapshot(): Promise<ConnectorHealthSnapshotResult> {
    const connectors = await this.connectorsRepository.findEnabledHealthSnapshotRows();
    return {
      connectors: connectors
        .filter(({ isLocal }) => !isLocal)
        .map(({ provider, status }) => ({ provider, status })),
      generatedAt: new Date().toISOString(),
    };
  }

  async createConnector(dto: CreateConnectorDto): Promise<ConnectorWithModels> {
    this.logger.log(`createConnector: creating connector "${dto.name}" provider=${dto.provider}`);
    const providerDefinition = await this.resolveProviderDefinition(dto);
    const encryptedConfig = dto.apiKey
      ? encrypt(dto.apiKey, AppConfig.get().ENCRYPTION_KEY)
      : undefined;
    const encryptedGatewayHeaders = this.encryptGatewayHeaders(dto.gatewayHeaders);

    const connector = await this.connectorsRepository.create({
      name: dto.name,
      provider: dto.provider,
      providerDefinitionId: providerDefinition?.id,
      authType: dto.authType,
      encryptedConfig,
      baseUrl: dto.baseUrl,
      region: dto.region,
      workspaceId: dto.workspaceId,
      accountId: dto.accountId,
      encryptedGatewayHeaders: encryptedGatewayHeaders ?? undefined,
      // The administrator's explicit answer wins; otherwise the provider
      // default decides. Without this, a connector added after the backfill
      // migration would arrive at the column default of `false` and serve paid
      // OpenAI traffic for free (ADR-082).
      isPayAsYouGo:
        dto.isPayAsYouGo ??
        providerDefinition?.defaultIsPayAsYouGo ??
        paygDefaultForProvider(dto.provider),
    });

    this.structuredLogger.logAction({
      level: LogLevel.INFO,
      message: `Connector created: ${dto.name} (${dto.provider})`,
      action: 'connector_created',
      service: ConnectorsService.name,
      connectorId: connector.id,
      provider: dto.provider,
    });

    void this.rabbitMQService.publish(EventPattern.CONNECTOR_CREATED, {
      connectorId: connector.id,
      provider: connector.provider,
      timestamp: new Date().toISOString(),
    });

    this.logger.log(
      `createConnector: completed — connectorId=${connector.id}, provider=${dto.provider}`,
    );
    return this.maskSecrets({
      ...connector,
      providerDisplayName: providerDefinition?.displayName,
      _count: { models: 0 },
    });
  }

  async getConnectors(
    query: ListConnectorsQueryDto,
  ): Promise<PaginatedResult<ConnectorWithModels>> {
    this.logger.debug(
      `getConnectors: listing — page=${String(query.page)}, limit=${String(query.limit)}, provider=${query.provider ?? 'all'}`,
    );
    const filters = {
      provider: query.provider,
      status: query.status,
      isEnabled: query.isEnabled,
      search: query.search,
    };

    const [connectors, total] = await Promise.all([
      this.connectorsRepository.findAll(filters, query.page, query.limit),
      this.connectorsRepository.countAll(filters),
    ]);

    const safeConnectors = connectors.map(({ providerDefinition, ...connector }) =>
      this.maskSecrets({ ...connector, providerDisplayName: providerDefinition?.displayName }),
    );

    return {
      data: safeConnectors,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async getConnector(id: string): Promise<ConnectorWithModels> {
    this.logger.debug(`getConnector: fetching connector ${id}`);
    const connector = await this.connectorsRepository.findById(id);
    if (!connector) {
      throw new EntityNotFoundException('Connector', id);
    }
    this.logger.debug(
      `getConnector: found connector ${id} "${connector.name}" (${connector.provider})`,
    );
    return this.maskSecrets({
      ...connector,
      providerDisplayName: connector.providerDefinition?.displayName,
      _count: connector._count,
    });
  }

  async updateConnector(id: string, dto: UpdateConnectorDto): Promise<ConnectorWithModels> {
    this.logger.log(`updateConnector: updating connector ${id}`);
    const connector = await this.connectorsRepository.findById(id);
    if (!connector) {
      throw new EntityNotFoundException('Connector', id);
    }

    const encryptedConfig = dto.apiKey
      ? encrypt(dto.apiKey, AppConfig.get().ENCRYPTION_KEY)
      : undefined;
    // `null` clears (the operator sent `{}`); `undefined` keeps what is stored.
    const encryptedGatewayHeaders = this.encryptGatewayHeaders(dto.gatewayHeaders);

    const updated = await this.connectorsRepository.update(id, {
      name: dto.name,
      authType: dto.authType,
      encryptedConfig,
      baseUrl: dto.baseUrl,
      region: dto.region,
      workspaceId: dto.workspaceId,
      accountId: dto.accountId,
      isEnabled: dto.isEnabled,
      isPayAsYouGo: dto.isPayAsYouGo,
      encryptedGatewayHeaders,
    });

    this.logPaygToggle(connector, updated, dto.isPayAsYouGo);

    void this.rabbitMQService.publish(EventPattern.CONNECTOR_UPDATED, {
      connectorId: updated.id,
      provider: updated.provider,
      timestamp: new Date().toISOString(),
    });

    this.logger.log(`updateConnector: completed — connectorId=${id}, provider=${updated.provider}`);
    return this.maskSecrets({ ...updated, _count: { models: 0 } });
  }

  /**
   * Audit trail for the PAYG lever.
   *
   * Flipping this decides whether every future request through the connector
   * debits a real customer's wallet, so who changed it, when, and what it was
   * before all have to be recoverable later — the same reason
   * `setModelExposure` records `previouslyExposed`. Skipped entirely when the
   * field was absent from the request, so a rename does not litter the audit
   * log with a no-op billing event.
   *
   * NO `connector.payg_policy_changed` EVENT IS PUBLISHED, deliberately.
   * auth-service caches the rolled-up policy for
   * PAYG_POLICY_CACHE_TTL_SECONDS (60 s), so a toggle already takes effect
   * inside a minute. Inventing a cache-bust event would add an exchange
   * binding, a consumer and a boot-ordering dependency to save at most 59
   * seconds on an action an administrator takes a handful of times a year.
   */
  private logPaygToggle(before: Connector, after: Connector, requested: boolean | undefined): void {
    if (requested === undefined || before.isPayAsYouGo === after.isPayAsYouGo) {
      return;
    }
    this.structuredLogger.logAction({
      level: LogLevel.INFO,
      message: `Connector PAYG metering ${after.isPayAsYouGo ? 'enabled' : 'disabled'}: ${after.name} (${after.provider})`,
      action: after.isPayAsYouGo ? 'connector_payg_enabled' : 'connector_payg_disabled',
      service: ConnectorsService.name,
      connectorId: after.id,
      provider: after.provider,
      metadata: { previousIsPayAsYouGo: before.isPayAsYouGo, isPayAsYouGo: after.isPayAsYouGo },
    });
  }

  /**
   * Internal contract for auth-service: which providers debit PAYG credit.
   *
   * Provider grain, not connector grain, because that is the grain the
   * reservation gate can address — `connectors` holds no unique constraint on
   * `provider`, so a `{provider, model}` chokepoint key cannot name one row
   * (ADR-082). The rollup itself lives in a utility so the rule "any ENABLED
   * connector makes the provider metered" is stated once and tested directly.
   */
  async getPaygPolicy(): Promise<ConnectorPaygPolicyResult> {
    const rows = await this.connectorsRepository.findPaygPolicyRows();
    const providers = rollUpPaygPolicy(rows);
    this.logger.debug(
      `getPaygPolicy: rolled ${String(rows.length)} connectors into ${String(Object.keys(providers).length)} providers`,
    );
    return { providers };
  }

  async deleteConnector(id: string): Promise<ConnectorWithModels> {
    this.logger.log(`deleteConnector: deleting connector ${id}`);
    const connector = await this.connectorsRepository.findById(id);
    if (!connector) {
      throw new EntityNotFoundException('Connector', id);
    }

    const deleted = await this.connectorsRepository.delete(id);

    void this.rabbitMQService.publish(EventPattern.CONNECTOR_DELETED, {
      connectorId: deleted.id,
      provider: deleted.provider,
      timestamp: new Date().toISOString(),
    });

    this.logger.log(`deleteConnector: completed — connectorId=${id}, provider=${deleted.provider}`);
    return this.maskSecrets({ ...deleted, _count: { models: 0 } });
  }

  async probeModelToolCapability(id: string, modelKey: string): Promise<ModelBehaviorProbeResult> {
    const connector = await this.connectorsRepository.findById(id);
    if (!connector) {
      throw new EntityNotFoundException('Connector', id);
    }
    return this.connectorsManager.probeModelToolCapability(connector, modelKey);
  }

  async testConnector(id: string): Promise<HealthCheckResult> {
    this.logger.log(`testConnector: testing connector ${id}`);
    const connector = await this.connectorsRepository.findById(id);
    if (!connector) {
      throw new EntityNotFoundException('Connector', id);
    }

    const result = await this.connectorsManager.testConnector(connector);

    this.structuredLogger.logAction({
      level: LogLevel.INFO,
      message: `Connector test result: ${result.status} (${String(result.latencyMs)}ms)`,
      action: 'connector_test_connection',
      service: ConnectorsService.name,
      connectorId: connector.id,
      provider: connector.provider,
      latencyMs: result.latencyMs,
      metadata: { status: result.status },
    });

    await this.publishHealthResult(connector, result);

    return result;
  }

  private async publishHealthResult(
    connector: Connector,
    result: HealthCheckResult,
  ): Promise<void> {
    await this.rabbitMQService.publish(EventPattern.CONNECTOR_HEALTH_CHECKED, {
      connectorId: connector.id,
      provider: connector.provider,
      status: result.status,
      latencyMs: result.latencyMs,
      timestamp: new Date().toISOString(),
    });
  }

  async syncModels(id: string): Promise<SyncModelsResult> {
    this.logger.log(`syncModels: syncing models for connector ${id}`);
    const connector = await this.connectorsRepository.findById(id);
    if (!connector) {
      throw new EntityNotFoundException('Connector', id);
    }

    const result = await this.connectorsManager.syncModels(connector);

    this.structuredLogger.logAction({
      level: LogLevel.INFO,
      message: `Models synced: ${String(result.modelsFound)} found, ${String(result.modelsAdded)} added, ${String(result.modelsRemoved)} removed`,
      action: 'connector_sync_models',
      service: ConnectorsService.name,
      connectorId: connector.id,
      provider: connector.provider,
      metadata: {
        modelsFound: result.modelsFound,
        modelsAdded: result.modelsAdded,
        modelsRemoved: result.modelsRemoved,
      },
    });

    void this.rabbitMQService.publish(EventPattern.CONNECTOR_SYNCED, {
      connectorId: connector.id,
      provider: connector.provider,
      modelsFound: result.modelsFound,
      modelsAdded: result.modelsAdded,
      modelsRemoved: result.modelsRemoved,
      timestamp: new Date().toISOString(),
    });

    return result;
  }

  async getConnectorConfig(provider: string): Promise<ConnectorConfigResult> {
    this.logger.debug(`getConnectorConfig: fetching config for provider=${provider}`);
    const connector = await this.connectorsRepository.findByProvider(provider);
    if (!connector) {
      throw new EntityNotFoundException('Connector', provider);
    }
    return this.connectorsManager.getExecutionConfig(connector);
  }

  async getModels(
    connectorId: string,
  ): Promise<Array<ConnectorModel & { providerDisplayName?: string }>> {
    this.logger.debug(`getModels: fetching models for connector ${connectorId}`);
    const connector = await this.connectorsRepository.findById(connectorId);
    if (!connector) {
      throw new EntityNotFoundException('Connector', connectorId);
    }
    const models = await this.connectorModelsRepository.findByConnectorId(connectorId);
    this.logger.debug(
      `getModels: returned ${String(models.length)} models for connector ${connectorId}`,
    );
    // A custom provider shows its own name, not the shared enum it is stored with.
    const providerDisplayName = connector.providerDefinition?.displayName;
    return providerDisplayName
      ? models.map((model) => ({ ...model, providerDisplayName }))
      : models;
  }

  // USER-facing model catalog for the chat picker: every ACTIVE model from
  // enabled connectors, with NO connector config/secrets. Gated by
  // MODEL_USE_ALLOWED (not connector-admin) so normal users can pick cloud
  // models without seeing the connector management surface.
  //
  // IMPORTANT — same list for every plan tier:
  // This endpoint returns the SAME model list to ALL users regardless of plan.
  // Plan-tier restrictions on model SELECTION are an admin-only surface managed
  // via PlanModelAccess (claw-auth-service). When that table has zero rows for
  // a plan (the default), every plan sees every connector model — see the
  // contract comment in claw-auth-service EntitlementsService.getForUser. The
  // ThreadSettings and MessageComposer model selectors both consume this list
  // unmodified; plan features (compare/judge/critic/research) gate WORKFLOWS,
  // never which model the user can pick.
  async getAvailableModels(): Promise<AvailableModelEntry[]> {
    this.logger.debug('getAvailableModels: listing exposed chat and audio-generation models');
    // Audio-OUTPUT models (tts, music) are kind AUDIO in the catalog, so they are asked for
    // explicitly; input-only audio models (whisper, transcribe, realtime) are dropped below.
    const rows = (await this.connectorModelsRepository.findExposedForCatalog(true)).filter((row) =>
      isPickerKind(row.kind, row.modelKey),
    );
    // The display name is re-formatted on READ, exactly as the public catalog
    // does it. Gemini's ids are namespaced (`models/gemini-2.5-pro`) and the
    // old sync stored the namespace in the name, so the composer's model picker
    // has been showing users "Models/gemini 2.5 Pro". Rows written before the
    // formatter existed still hold the mangled name, and a user must not have
    // to wait for an administrator to re-sync a connector before the list stops
    // looking broken. The formatter is idempotent, so a clean name is untouched.
    return rows.map(({ connector, ...model }) => {
      const provider = connector.providerDefinition?.key ?? model.provider;
      const media = snapshotMediaOutputFields(model.modelKey, provider);
      // A speech or music model reads text only. The sync's capability guess can leave
      // supportsVision / supportsVideoInput true on it, which showed a "Vision" badge.
      const audioOut =
        media.mediaKind === 'AUDIO' ? { supportsVision: false, supportsVideoInput: false } : {};
      return {
        ...model,
        provider,
        providerDisplayName: connector.providerDefinition?.displayName,
        displayName: formatModelDisplayName(model.displayName),
        ...media,
        ...audioOut,
      };
    });
  }

  // The exposed models of the given non-chat kinds, shaped like `getAvailableModels` rows so one client
  // type reads both. The kind stays as stored (IMAGE, VIDEO, TRANSCRIPTION, DECISION, AUDIO).
  async getModelsByKind(kinds: readonly ModelKind[]): Promise<AvailableModelEntry[]> {
    const rows = await this.connectorModelsRepository.findExposedByKinds(kinds);
    return rows.map(({ connector, ...model }) => {
      const provider = connector.providerDefinition?.key ?? model.provider;
      return {
        ...model,
        provider,
        providerDisplayName: connector.providerDefinition?.displayName,
        displayName: formatModelDisplayName(model.displayName),
        ...snapshotMediaOutputFields(model.modelKey, provider),
      };
    });
  }

  // Admin exposure control. The connector is verified first so a bad id fails as
  // NOT FOUND rather than silently updating nothing, and the previously exposed
  // keys are captured before the write so the caller can report what an unexpose
  // actually took away. setExposure only touches rows that already exist and are
  // not REMOVED, so a forged modelKey changes nothing.
  //
  // Exposing a non-chat model (TOOL, EMBEDDING, input-only AUDIO) is ALLOWED —
  // exposure also serves tool use — but the answer names it in `notInPicker`
  // with its kind and reason, so the admin is told at once that chat will still
  // not show it. An owner re-exposed `models/gemini-decision-1` (TOOL) believing
  // chat hid it by mistake (2026-11-22).
  async setModelExposure(
    connectorId: string,
    modelKeys: string[],
    exposed: boolean,
  ): Promise<{ updated: number; previouslyExposed: string[]; notInPicker: NotInPickerModel[] }> {
    const connector = await this.connectorsRepository.findById(connectorId);
    if (!connector) {
      throw new EntityNotFoundException('Connector', connectorId);
    }
    const previouslyExposed = await this.connectorModelsRepository.findExposedKeys(
      connectorId,
      modelKeys,
    );
    const { updated } = await this.connectorModelsRepository.setExposure(
      connectorId,
      modelKeys,
      exposed,
    );
    this.logger.log(
      `setModelExposure: connector=${connectorId} exposed=${String(exposed)} requested=${String(modelKeys.length)} updated=${String(updated)}`,
    );
    // Exposure decides what ClawAI offers to everyone, so who changed it and
    // what it took away has to be recoverable later. previouslyExposed is the
    // before-state: on an unexpose it names exactly what stopped being
    // available, which a count alone would not tell an investigator.
    this.structuredLogger.logAction({
      level: LogLevel.INFO,
      message: `Model exposure ${exposed ? 'granted' : 'revoked'} on connector ${connectorId}`,
      action: exposed ? 'model_exposure_granted' : 'model_exposure_revoked',
      service: ConnectorsService.name,
      connectorId,
      metadata: { requestedModelKeys: modelKeys, previouslyExposed, updated },
    });

    // Consumers cache exposure to keep the check off the message hot path. This
    // is what tells them to drop that cache, so an unexpose takes effect while
    // the administrator is still on the screen rather than up to a TTL later.
    // Fire-and-forget: a missed event costs at most one cache lifetime, and
    // blocking the administrator's request on the broker would be worse.
    void this.rabbitMQService.publish(EventPattern.CONNECTOR_MODEL_EXPOSURE_CHANGED, {
      connectorId,
      modelKeys,
      exposed,
      updated,
      timestamp: new Date().toISOString(),
    });
    const notInPicker = exposed ? await this.findNotInPicker(connectorId, modelKeys) : [];
    if (notInPicker.length > 0) {
      this.logger.warn(
        `setModelExposure: exposed ${String(notInPicker.length)} model(s) the chat picker will not show (non-chat kind): ${notInPicker.map((model) => model.modelKey).join(', ')}`,
      );
    }
    return { updated, previouslyExposed, notInPicker };
  }

  private async findNotInPicker(
    connectorId: string,
    modelKeys: string[],
  ): Promise<NotInPickerModel[]> {
    const rows = await this.connectorModelsRepository.findKinds(connectorId, modelKeys);
    return rows.filter((row) => !isPickerKind(row.kind, row.modelKey));
  }

  // F093: administrator switch for Anthropic prompt caching, per model. The
  // connector is verified first (a bad id is NOT FOUND, not a silent no-op) and
  // the change is logged with who-and-what, because it changes what a request
  // costs: a cache write is billed at a premium. The new value reaches
  // chat-service through the models snapshot's cache window.
  async setModelPromptCaching(
    connectorId: string,
    modelKeys: string[],
    enabled: boolean,
  ): Promise<{ updated: number }> {
    const connector = await this.connectorsRepository.findById(connectorId);
    if (!connector) {
      throw new EntityNotFoundException('Connector', connectorId);
    }
    const { updated } = await this.connectorModelsRepository.setPromptCaching(
      connectorId,
      modelKeys,
      enabled,
    );
    this.logger.log(
      `setModelPromptCaching: connector=${connectorId} enabled=${String(enabled)} requested=${String(modelKeys.length)} updated=${String(updated)}`,
    );
    this.structuredLogger.logAction({
      level: LogLevel.INFO,
      message: `Prompt caching ${enabled ? 'enabled' : 'disabled'} on connector ${connectorId}`,
      action: enabled ? 'model_prompt_caching_enabled' : 'model_prompt_caching_disabled',
      service: ConnectorsService.name,
      connectorId,
      metadata: { requestedModelKeys: modelKeys, updated },
    });
    return { updated };
  }

  // Internal contract for auth-service. Returns only the pairs that are
  // currently offerable. It deliberately does not say WHY a pair was rejected:
  // this endpoint is reachable service-to-service and must not become a way to
  // probe which models exist but are hidden.
  async validateExposedModels(
    pairs: Array<{ provider: string; model: string }>,
  ): Promise<{ valid: Array<{ provider: string; model: string }> }> {
    // Widen to every catalog spelling, then answer in the caller's spelling.
    const rows = await this.connectorModelsRepository.findExposedPairs(expandExposurePairs(pairs));
    const valid = requestedPairsMatching(pairs, rows);
    this.logger.debug(
      `validateExposedModels: requested=${String(pairs.length)} valid=${String(valid.length)}`,
    );
    return { valid };
  }

  private encryptGatewayHeaders(
    headers: Record<string, string> | undefined,
  ): string | null | undefined {
    const plaintext = serializeGatewayHeaders(headers);
    return typeof plaintext === 'string'
      ? encrypt(plaintext, AppConfig.get().ENCRYPTION_KEY)
      : plaintext;
  }

  private async resolveProviderDefinition(
    dto: CreateConnectorDto,
  ): Promise<ConnectorProviderDefinition | null | undefined> {
    const definition = await this.findProviderDefinition(dto);
    if (!definition && dto.provider === ConnectorProvider.CUSTOM_OPENAI_COMPATIBLE) {
      throw new BusinessException(
        'Custom provider definition is unavailable',
        'PROVIDER_DEFINITION_REQUIRED',
        409,
      );
    }
    if (definition && !definition.isBuiltIn) {
      this.assertProviderAuthMatches(definition, dto.authType);
    }
    if (definition?.isBuiltIn && !definition.isActive) {
      throw new BusinessException('Provider is inactive', 'PROVIDER_INACTIVE', 409);
    }
    return definition;
  }

  private findProviderDefinition(
    dto: CreateConnectorDto,
  ): Promise<ConnectorProviderDefinition | null | undefined> {
    if (dto.providerDefinitionId) {
      return this.providerDefinitionsService
        ? this.providerDefinitionsService.findActiveById(dto.providerDefinitionId)
        : Promise.resolve(null);
    }
    return dto.provider === ConnectorProvider.CUSTOM_OPENAI_COMPATIBLE
      ? Promise.resolve(null)
      : (this.providerDefinitionsService?.findBuiltInByProvider(dto.provider) ??
          Promise.resolve(null));
  }

  private assertProviderAuthMatches(
    definition: ConnectorProviderDefinition,
    authType: ConnectorAuthType,
  ): void {
    if (definition.authType !== authType) {
      throw new BusinessException(
        'Connector auth does not match its provider definition',
        'PROVIDER_AUTH_MISMATCH',
      );
    }
  }

  // Gateway header values are credentials too (F092); the ciphertext is masked
  // the same way so a response never carries either.
  private maskSecrets<
    T extends { encryptedConfig?: string | null; encryptedGatewayHeaders?: string | null },
  >(connector: T): T {
    const masked = connector.encryptedConfig
      ? { ...connector, encryptedConfig: '****' }
      : connector;
    return masked.encryptedGatewayHeaders ? { ...masked, encryptedGatewayHeaders: '****' } : masked;
  }
}
