import { Injectable, Logger } from '@nestjs/common';
import { HttpMethod } from '@claw/shared-types';
import { declaredHost, httpRequest } from '@claw/shared-utilities';

import { AppConfig } from '../../../app/config/app.config';
import {
  OLLAMA_CONNECTOR_CONFIG_PATH,
  OLLAMA_CONNECTOR_KEY_CACHE_MS,
  OLLAMA_CONNECTOR_KEY_TIMEOUT_MS,
} from '../../../common/constants/search.constants';
import { ollamaConnectorConfigSchema } from '../dto/ollama-connector-config.dto';
import type { CachedConnectorKey } from '../types/ollama-connector-key.types';
import { isOllamaCloudBaseUrl } from '../utilities/ollama-cloud-url.utility';

/**
 * Reads the Ollama Cloud key the operator gave the Ollama connector. Never throws and never
 * logs the key: without it the search provider simply runs keyless, as before.
 */
@Injectable()
export class OllamaConnectorKeyClient {
  private readonly logger = new Logger(OllamaConnectorKeyClient.name);
  private cached: CachedConnectorKey | undefined;

  async getCloudApiKey(): Promise<string | undefined> {
    if (this.cached !== undefined && Date.now() < this.cached.expiresAt) {
      return this.cached.apiKey;
    }
    const apiKey = await this.fetchCloudApiKey();
    this.cached = { apiKey, expiresAt: Date.now() + OLLAMA_CONNECTOR_KEY_CACHE_MS };
    return apiKey;
  }

  private async fetchCloudApiKey(): Promise<string | undefined> {
    const { CONNECTOR_SERVICE_URL, INTER_SERVICE_AUTH_TOKEN } = AppConfig.get();
    try {
      const response = await httpRequest<unknown>({
        url: `${CONNECTOR_SERVICE_URL}${OLLAMA_CONNECTOR_CONFIG_PATH}`,
        method: HttpMethod.GET,
        headers: { Authorization: `Service ${INTER_SERVICE_AUTH_TOKEN}` },
        timeoutMs: OLLAMA_CONNECTOR_KEY_TIMEOUT_MS,
        allowedHosts: declaredHost(CONNECTOR_SERVICE_URL),
      });
      const config = ollamaConnectorConfigSchema.safeParse(response.data);
      if (!response.ok || !config.success) {
        this.logger.warn(`fetchCloudApiKey: no connector config, HTTP ${String(response.status)}`);
        return undefined;
      }
      // A connector pointing at a local Ollama holds no cloud key.
      return isOllamaCloudBaseUrl(config.data.baseUrl ?? '') ? config.data.apiKey : undefined;
    } catch (error: unknown) {
      this.logger.warn(
        `fetchCloudApiKey: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
      return undefined;
    }
  }
}
