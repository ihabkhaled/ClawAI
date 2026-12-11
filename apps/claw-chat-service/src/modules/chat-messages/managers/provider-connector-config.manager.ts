import { type Logger } from '@nestjs/common';
import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader, httpRequest, recordGet } from '../../../common/utilities';
import { BusinessException } from '../../../common/errors';
import { OLLAMA_CONNECTOR_PROVIDER, PROVIDER_BASE_URLS } from '../../../common/constants';
import type { ConnectorConfigResponse, ResolvedProviderConfig } from '../types/execution.types';
import { toProviderHttpFailure } from '../utilities/provider-http-failure.utility';
import type { OllamaConnectorBaseUrlResolver } from '../types/chat-execution-collaborators.types';

/** The base URL, key and extra headers of a provider, as connector-service holds them. */
export class ProviderConnectorConfigManager {
  constructor(
    private readonly logger: Logger,
    private readonly resolveOllamaBaseUrl: OllamaConnectorBaseUrlResolver,
  ) {}

  async resolveProviderConfig(provider: string): Promise<ResolvedProviderConfig> {
    this.logger.debug(`resolveProviderConfig: fetching connector config for ${provider}`);
    const connectorConfig = await this.fetchConnectorConfig(provider);
    this.logger.debug(`resolveProviderConfig: connector config received for ${provider}`);
    const providerBaseUrls = PROVIDER_BASE_URLS as Readonly<Record<string, string>>;
    const connectorBaseUrl = connectorConfig.baseUrl?.trim() ?? '';
    const defaultBaseUrl = recordGet(providerBaseUrls, provider) ?? '';
    const baseUrl =
      provider === OLLAMA_CONNECTOR_PROVIDER
        ? this.resolveOllamaBaseUrl(connectorBaseUrl, defaultBaseUrl)
        : (connectorConfig.baseUrl ?? defaultBaseUrl);

    if (!baseUrl) {
      this.logger.error(`resolveProviderConfig: no base URL for provider ${provider}`);
      throw new BusinessException(
        `No base URL configured for provider ${provider}`,
        'MISSING_PROVIDER_BASE_URL',
      );
    }

    if (!connectorConfig.apiKey) {
      this.logger.error(`resolveProviderConfig: no API key for provider ${provider}`);
      throw new BusinessException(
        `No API key configured for provider ${provider}`,
        'MISSING_PROVIDER_API_KEY',
      );
    }

    this.logger.debug(`resolveProviderConfig: resolved baseUrl=${baseUrl} for ${provider}`);
    return {
      baseUrl,
      apiKey: connectorConfig.apiKey,
      ...(connectorConfig.gatewayHeaders === undefined
        ? {}
        : { gatewayHeaders: connectorConfig.gatewayHeaders }),
      ...(typeof connectorConfig.supportsStreaming === 'boolean'
        ? { supportsStreaming: connectorConfig.supportsStreaming }
        : {}),
    };
  }

  private async fetchConnectorConfig(provider: string): Promise<ConnectorConfigResponse> {
    const normalizedProvider = provider.toUpperCase();
    this.logger.debug(`fetchConnectorConfig: fetching config for provider=${normalizedProvider}`);
    const config = AppConfig.get();
    const encodedProvider = encodeURIComponent(normalizedProvider);
    const url = `${config.CONNECTOR_SERVICE_URL}/api/v1/internal/connectors/config?provider=${encodedProvider}`;

    const response = await httpRequest<ConnectorConfigResponse>({
      url,
      method: 'GET',
      headers: { Authorization: buildInterServiceAuthHeader() },
      timeoutMs: 10_000,
    });

    if (!response.ok) {
      throw toProviderHttpFailure({
        status: response.status,
        body: response.data,
        failureCode: 'CONNECTOR_CONFIG_FETCH_FAILED',
        fallbackMessage: `Failed to fetch connector config for provider ${provider}`,
      });
    }

    return response.data;
  }
}
