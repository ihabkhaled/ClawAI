import { Injectable, Logger, Optional } from '@nestjs/common';
import type { ModelBehaviorProbeResult } from '@claw/shared-types';
import { CachedSettingsReader } from '@claw/shared-settings';
import { getConnectorPreset, resolvePresetBaseUrl } from '@claw/shared-utilities';
import {
  type Connector,
  type ConnectorProviderDefinition,
  ModelSyncStatus,
} from '../../../generated/prisma';
import {
  CAPABILITY_PROBE_UNSUPPORTED_CODE,
  CAPABILITY_PROBE_UNSUPPORTED_ID,
} from '../constants/ollama-tool-probe.constants';
import { AppConfig } from '../../../app/config/app.config';
import { decrypt } from '../../../common/utilities';
import { BusinessException } from '../../../common/errors';
import { ConnectorModelsRepository } from '../repositories/connector-models.repository';
import { HealthEventsRepository } from '../repositories/health-events.repository';
import { SyncRunsRepository } from '../repositories/sync-runs.repository';
import { ModelEventsRepository } from '../repositories/model-events.repository';
import { detectSyncModelEvents } from '../utilities/sync-model-events.utility';
import { ConnectorsRepository } from '../repositories/connectors.repository';
import { withKnownContextWindows } from '../utilities/model-context-window.utility';
import { parseGatewayHeaders } from '../utilities/gateway-headers.utility';
import { getAdapter } from './adapters/adapter-factory';
import { OpenAICompatibleAdapter } from './adapters/openai-compatible.adapter';
import { ProviderDefinitionsService } from '../services/provider-definitions.service';
import { connectorSettingsRegistry } from '../../tunable-settings/settings/connector.settings';
import { chatBaseUrlWithPrefix } from '../utilities/chat-path.utility';
import { withCustomAuthHeader } from '../utilities/provider-auth-header.utility';
import {
  toProviderAuthHeader,
  toRuntimeConnectorPreset,
} from '../utilities/runtime-provider-preset.utility';
import { type ConnectorConfig, type ProviderAdapter } from './provider-adapter.interface';
import {
  type HealthCheckResult,
  type NormalizedModel,
  type SyncEventBaseline,
  type SyncModelsResult,
} from '../types/connectors.types';

@Injectable()
export class ConnectorsManager {
  private readonly logger = new Logger(ConnectorsManager.name);

  constructor(
    private readonly connectorsRepository: ConnectorsRepository,
    private readonly connectorModelsRepository: ConnectorModelsRepository,
    private readonly healthEventsRepository: HealthEventsRepository,
    private readonly syncRunsRepository: SyncRunsRepository,
    @Optional() private readonly providerDefinitionsService?: ProviderDefinitionsService,
    @Optional() private readonly modelEventsRepository?: ModelEventsRepository,
    @Optional() private readonly settings?: CachedSettingsReader,
  ) {}

  /**
   * Runs the behavioural tool probe for one model on this connector (§9.2).
   *
   * Only the Ollama adapter implements a probe today, so this reports an
   * explicit unsupported result for the others rather than silently returning
   * a pass — an unprobed model must never look proven.
   */
  async probeModelToolCapability(
    connector: Connector,
    modelKey: string,
  ): Promise<ModelBehaviorProbeResult> {
    const config = this.getDecryptedConfig(connector);
    const adapter = await this.getAdapter(connector);
    if (typeof adapter.probeToolCapability !== 'function') {
      this.logger.warn(
        `probeModelToolCapability: provider ${connector.provider} has no probe implementation`,
      );
      return {
        probeId: CAPABILITY_PROBE_UNSUPPORTED_ID,
        passed: false,
        checkedAt: new Date().toISOString(),
        failureCode: CAPABILITY_PROBE_UNSUPPORTED_CODE,
      };
    }
    this.logger.log(`probeModelToolCapability: probing ${modelKey} on connector ${connector.id}`);
    return adapter.probeToolCapability(config, modelKey);
  }

  async testConnector(connector: Connector): Promise<HealthCheckResult> {
    this.logger.log(
      `testConnector: testing connector ${connector.id} provider=${connector.provider}`,
    );
    this.logger.debug('testConnector: decrypting connector config');
    const config = this.getDecryptedConfig(connector);
    this.logger.debug(`testConnector: getting adapter for provider=${connector.provider}`);
    const adapter = await this.getAdapter(connector);
    this.logger.debug('testConnector: running health check');
    const result = await adapter.healthCheck(config);

    this.logger.log(
      `testConnector: result status=${result.status} latencyMs=${String(result.latencyMs)}`,
    );
    this.logger.debug('testConnector: storing health event');
    await this.healthEventsRepository.create({
      connectorId: connector.id,
      status: result.status,
      latencyMs: result.latencyMs,
      errorMessage: result.errorMessage,
    });

    this.logger.debug(`testConnector: updating connector status to ${result.status}`);
    await this.connectorsRepository.update(connector.id, { status: result.status });
    this.logger.debug('testConnector: connector status updated');
    return result;
  }

  async syncModels(connector: Connector): Promise<SyncModelsResult> {
    this.logger.log(
      `syncModels: syncing models for connector ${connector.id} provider=${connector.provider}`,
    );
    this.logger.debug('syncModels: decrypting connector config');
    const config = this.getDecryptedConfig(connector);
    this.logger.debug(`syncModels: getting adapter for provider=${connector.provider}`);
    const adapter = await this.getAdapter(connector);

    this.logger.debug('syncModels: creating sync run record');
    const syncRun = await this.syncRunsRepository.create({
      connectorId: connector.id,
      status: ModelSyncStatus.RUNNING,
    });
    this.logger.debug(`syncModels: sync run created id=${syncRun.id}`);

    try {
      this.logger.debug('syncModels: fetching models from provider');
      const existingModels = await this.connectorModelsRepository.findByConnectorId(connector.id);
      const existingKeys = new Set(existingModels.map((model) => model.modelKey));
      const models = withKnownContextWindows(
        connector.provider,
        await adapter.syncModels({
          ...config,
          catalogMaxModels: this.settings?.get(
            connectorSettingsRegistry.settings.ollamaCatalogMaxModels,
          ),
        }),
      );
      this.logger.debug(`syncModels: provider returned ${String(models.length)} models`);
      const nextKeys = new Set(models.map((model) => model.modelKey));

      this.logger.debug('syncModels: replacing connector models with latest provider snapshot');
      const syncResult = await this.connectorModelsRepository.replaceMany(
        connector.id,
        connector.provider,
        models,
      );

      await this.recordModelEvents(connector, existingModels, models);

      const modelsAdded = models.filter((model) => !existingKeys.has(model.modelKey)).length;
      const modelsRemoved = existingModels.filter((model) => !nextKeys.has(model.modelKey)).length;

      if (syncResult.deleted !== modelsRemoved) {
        this.logger.warn(
          `syncModels: deleted count ${String(syncResult.deleted)} did not match computed removed count ${String(modelsRemoved)}`,
        );
      }

      this.logger.debug('syncModels: updating sync run as COMPLETED');
      await this.syncRunsRepository.update(syncRun.id, {
        status: ModelSyncStatus.COMPLETED,
        modelsFound: models.length,
        modelsAdded,
        modelsRemoved,
        completedAt: new Date(),
      });

      this.logger.log(
        `syncModels: completed - found=${String(models.length)} added=${String(modelsAdded)} removed=${String(modelsRemoved)}`,
      );
      return { modelsFound: models.length, modelsAdded, modelsRemoved };
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown sync error';
      this.logger.error(`syncModels: failed for connector ${connector.id} - ${errorMessage}`);
      this.logger.debug('syncModels: updating sync run as FAILED');
      await this.syncRunsRepository.update(syncRun.id, {
        status: ModelSyncStatus.FAILED,
        errorMessage,
        completedAt: new Date(),
      });
      throw error;
    }
  }

  /**
   * The visibility trail: a kind flip or an unexpose done by this sync is
   * written to `connector_model_events` with before/after. Best effort — a
   * failed write is logged and never fails the sync that already landed.
   */
  private async recordModelEvents(
    connector: Connector,
    before: SyncEventBaseline[],
    listed: NormalizedModel[],
  ): Promise<void> {
    if (this.modelEventsRepository === undefined) return;
    const events = detectSyncModelEvents(connector.id, connector.provider, before, listed);
    if (events.length === 0) return;
    try {
      await this.modelEventsRepository.createMany(events);
      this.logger.log(
        `syncModels: recorded ${String(events.length)} model event(s) for connector ${connector.id}`,
      );
    } catch (error: unknown) {
      this.logger.warn(
        `syncModels: model events not recorded for connector ${connector.id} - ${(error as Error).message}`,
      );
    }
  }

  getDecryptedConfig(connector: Connector): ConnectorConfig {
    this.logger.debug(`getDecryptedConfig: decrypting config for connector ${connector.id}`);
    const config = AppConfig.get();
    const apiKey = connector.encryptedConfig
      ? decrypt(connector.encryptedConfig, config.ENCRYPTION_KEY)
      : '';
    const gatewayHeaders = parseGatewayHeaders(
      connector.encryptedGatewayHeaders
        ? decrypt(connector.encryptedGatewayHeaders, config.ENCRYPTION_KEY)
        : null,
    );
    const gatewayHeaderCount = Object.keys(gatewayHeaders).length;
    // Names and values are both withheld: a gateway header is a credential.
    this.logger.debug(
      `getDecryptedConfig: config decrypted — hasApiKey=${String(apiKey.length > 0)} baseUrl=${connector.baseUrl ?? 'default'} gatewayHeaders=${String(gatewayHeaderCount)}`,
    );

    return {
      provider: connector.provider,
      apiKey,
      baseUrl: connector.baseUrl ?? undefined,
      region: connector.region ?? undefined,
      workspaceId: connector.workspaceId ?? undefined,
      accountId: connector.accountId ?? undefined,
      ...(gatewayHeaderCount > 0 ? { gatewayHeaders } : {}),
    };
  }

  /**
   * The config chat-service executes with. For an OpenAI-compatible preset the
   * base URL is resolved HERE — the connector's own URL or the preset default,
   * with `{ACCOUNT_ID}` filled — so no caller ever sees a template (ADR-117).
   * Bespoke providers pass through unchanged; chat-service keeps its own
   * defaults for those.
   */
  async getExecutionConfig(connector: Connector): Promise<ConnectorConfig> {
    const [config, definition] = await Promise.all([
      Promise.resolve(this.getDecryptedConfig(connector)),
      connector.providerDefinitionId
        ? this.providerDefinitionsService?.findActiveById(connector.providerDefinitionId)
        : Promise.resolve(null),
    ]);
    const preset =
      definition && !definition.isBuiltIn
        ? toRuntimeConnectorPreset(definition)
        : getConnectorPreset(connector.provider);
    if (preset === undefined) {
      return config;
    }
    try {
      return {
        ...config,
        gatewayHeaders: withCustomAuthHeader(config, definition),
        provider: definition && !definition.isBuiltIn ? definition.key : config.provider,
        baseUrl: this.withChatPrefix(
          resolvePresetBaseUrl(preset, config.baseUrl, config.accountId),
          definition,
        ),
      };
    } catch (error: unknown) {
      const reason = error instanceof Error ? error.message : 'unresolvable base URL';
      throw new BusinessException(
        `Connector ${connector.id} cannot build its ${preset.displayName} URL: ${reason}`,
        'CONNECTOR_BASE_URL_UNRESOLVED',
      );
    }
  }

  // chat-service posts to <baseUrl>/chat/completions; a custom provider that serves
  // chat under a prefix (/v1/chat/completions) gets the prefix folded into the base.
  private withChatPrefix(
    baseUrl: string,
    definition: ConnectorProviderDefinition | null | undefined,
  ): string {
    return definition && !definition.isBuiltIn
      ? chatBaseUrlWithPrefix(baseUrl, definition.chatCompletionsPath)
      : baseUrl;
  }

  private async getAdapter(connector: Connector): Promise<ProviderAdapter> {
    if (!connector.providerDefinitionId) return getAdapter(connector.provider);
    const definition = await this.providerDefinitionsService?.findActiveById(
      connector.providerDefinitionId,
    );
    if (!definition) {
      throw new BusinessException('Provider definition unavailable', 'PROVIDER_INACTIVE');
    }
    return definition.isBuiltIn
      ? getAdapter(connector.provider)
      : new OpenAICompatibleAdapter(
          toRuntimeConnectorPreset(definition),
          toProviderAuthHeader(definition),
          definition.defaultBaseUrl ?? undefined,
        );
  }
}
