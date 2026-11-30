import { Logger } from '@nestjs/common';
import { HttpMethod } from '@claw/shared-types';
import { httpRequest } from '@claw/shared-utilities';
import { z } from 'zod';

import { AppConfig } from '../../../app/config/app.config';
import { LLAMACPP_PROVIDER, OLLAMA_PROVIDER } from '../../../common/constants/execution.constants';
import { buildInterServiceAuthHeader } from '../../../common/utilities';
import {
  LLAMACPP_INSTALLED_MODELS_PATH,
  OLLAMA_INSTALLED_MODELS_PATH,
} from '../constants/local-runtime-models.constants';
import { CLOUD_FORWARDED_MODEL_TAG } from '../constants/local-only.constants';
import type { LocalModelsAvailability } from '../types/local-models-availability.types';
import {
  MODEL_EXPOSURE_CACHE_TTL_MS,
  MODEL_EXPOSURE_TIMEOUT_MS,
} from '../constants/model-exposure.constants';
import { isInstalledSpelling } from '../utilities/local-runtime-model.utility';

const ollamaInstalledSchema = z.object({
  models: z.array(z.object({ name: z.string(), tag: z.string().nullish() })),
});
const llamacppInstalledSchema = z.object({
  models: z.array(z.object({ modelKey: z.string() })),
});

/**
 * What is installed on the operator's own runtimes. The connector exposure registry has no row for them, so this is
 * the answer to "does ClawAI offer this model" for a local pick. Fails CLOSED: a runtime that cannot answer offers
 * nothing. A list is kept as long as an exposure answer; a failure is never cached.
 */
export class LocalRuntimeModelsClient {
  private static readonly cache = new Map<
    string,
    { names: ReadonlySet<string>; expiresAt: number }
  >();
  private readonly logger = new Logger(LocalRuntimeModelsClient.name);

  async isInstalled(provider: string, model: string): Promise<boolean> {
    return isInstalledSpelling(model, await this.installedNames(provider));
  }

  async availability(): Promise<LocalModelsAvailability> {
    const [ollama, llamacpp] = await Promise.all([
      this.list(OLLAMA_PROVIDER),
      this.list(LLAMACPP_PROVIDER),
    ]);
    return {
      privacyFirstAvailable: ollama.length > 0,
      models: [
        ...ollama.map((model) => ({ provider: OLLAMA_PROVIDER, model })),
        ...llamacpp.map((model) => ({ provider: LLAMACPP_PROVIDER, model })),
      ],
    };
  }

  /** Every model that runs on this server. A cloud-forwarding tag is not one. */
  async list(provider: string): Promise<string[]> {
    return [...(await this.installedNames(provider))].filter(
      (name) => !CLOUD_FORWARDED_MODEL_TAG.test(name),
    );
  }

  static invalidateAll(): void {
    LocalRuntimeModelsClient.cache.clear();
  }

  private async installedNames(provider: string): Promise<ReadonlySet<string>> {
    const hit = LocalRuntimeModelsClient.cache.get(provider);
    if (hit && hit.expiresAt > Date.now()) {
      return hit.names;
    }
    const names = await (provider === LLAMACPP_PROVIDER
      ? this.fetchLlamacpp()
      : this.fetchOllama());
    if (names === null) {
      this.logger.error(
        `installedNames: the ${provider} runtime did not answer; nothing is offered`,
      );
      return new Set();
    }
    LocalRuntimeModelsClient.cache.set(provider, {
      names,
      expiresAt: Date.now() + MODEL_EXPOSURE_CACHE_TTL_MS,
    });
    return names;
  }

  private async fetchOllama(): Promise<ReadonlySet<string> | null> {
    const data = await this.get(
      `${AppConfig.get().OLLAMA_SERVICE_URL}${OLLAMA_INSTALLED_MODELS_PATH}`,
    );
    const parsed = ollamaInstalledSchema.safeParse(data);
    return parsed.success
      ? new Set(parsed.data.models.map((m) => (m.tag ? `${m.name}:${m.tag}` : m.name)))
      : null;
  }

  private async fetchLlamacpp(): Promise<ReadonlySet<string> | null> {
    const data = await this.get(
      `${AppConfig.get().LLAMACPP_SERVICE_URL}${LLAMACPP_INSTALLED_MODELS_PATH}`,
    );
    const parsed = llamacppInstalledSchema.safeParse(data);
    return parsed.success ? new Set(parsed.data.models.map((m) => m.modelKey)) : null;
  }

  private async get(url: string): Promise<unknown> {
    try {
      const response = await httpRequest<unknown>({
        url,
        method: HttpMethod.GET,
        headers: { Authorization: buildInterServiceAuthHeader() },
        timeoutMs: MODEL_EXPOSURE_TIMEOUT_MS,
      });
      return response.ok ? response.data : null;
    } catch {
      return null;
    }
  }
}
