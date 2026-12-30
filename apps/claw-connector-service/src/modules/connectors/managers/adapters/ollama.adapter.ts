import { Injectable, Logger } from '@nestjs/common';

import { declaredHost } from '@claw/shared-utilities';

import { httpGet, httpGetText, httpPost } from '../../../../common/utilities/http.utility';
import { trimTrailingSlashes } from '../../../../common/utilities/trailing-slash.utility';
import { ConnectorStatus, ModelLifecycle } from '../../../../generated/prisma';
import {
  describeOllamaToolCapability,
  isOllamaToolCapableModel,
} from '../../constants/ollama-tool-heuristics.constants';
import {
  CapabilityConfidence,
  CapabilityEvidenceSource,
  type ModelBehaviorProbeResult,
} from '@claw/shared-types';
import { resolveOllamaCloudModelMetadata } from '../../constants/ollama-cloud-models.constants';
import { connectorSettingsRegistry } from '../../../tunable-settings/settings/connector.settings';
import { mapWithConcurrency } from '../../utilities/bounded-concurrency.utility';
import {
  ollamaVisionFields,
  parseOllamaCapabilities,
} from '../../utilities/ollama-capabilities.utility';
import { parseOllamaEffortValues } from '../../utilities/listed-effort.utility';
import {
  OLLAMA_CATALOG_CLOUD_URL,
  OLLAMA_CATALOG_LIBRARY_LINK_REGEX,
  OLLAMA_CATALOG_POPULAR_URL,
  OLLAMA_CATALOG_USER_AGENT,
  OLLAMA_CLOUD_API_BASE_URL,
  OLLAMA_LOCALHOST_PATTERNS,
  OLLAMA_SHOW_CACHE_TTL_MS,
  OLLAMA_SHOW_CONCURRENCY,
  OLLAMA_SHOW_FAILURE_RETRY_MS,
  OLLAMA_SHOW_MAX_LOOKUPS_PER_SYNC,
  OLLAMA_SHOW_SYNC_BUDGET_MS,
  OLLAMA_SHOW_TIMEOUT_MS,
  OLLAMA_THINKING_CAPABILITY,
} from '../../constants/ollama.constants';
import { parseOllamaContextLength } from '../../utilities/ollama-context-length.utility';
import {
  OLLAMA_TOOL_PROBE_FAILURE_NO_CALL,
  OLLAMA_TOOL_PROBE_FAILURE_REQUEST,
  OLLAMA_TOOL_PROBE_FAILURE_WRONG_TOOL,
  OLLAMA_TOOL_PROBE_ID,
  OLLAMA_TOOL_PROBE_OPTIONS,
  OLLAMA_TOOL_PROBE_PROMPT,
  OLLAMA_TOOL_PROBE_TIMEOUT_MS,
  OLLAMA_TOOL_PROBE_TOOL,
} from '../../constants/ollama-tool-probe.constants';
import { type HealthCheckResult, type NormalizedModel } from '../../types/connectors.types';
import {
  type OllamaModelsResponse,
  type OllamaProbeChatResponse,
  type OllamaShowCacheEntry,
  type OllamaShownFacts,
} from '../../types/provider-api.types';
import {
  type ConnectorConfig,
  type ProviderAdapter,
  type ProviderCapabilities,
} from '../provider-adapter.interface';

@Injectable()
export class OllamaAdapter implements ProviderAdapter {
  private readonly logger = new Logger(OllamaAdapter.name);
  // Process-lifetime cache of /api/show answers, keyed by base URL + model.
  // The adapter is a singleton (adapter-factory), so this spans every sync.
  private readonly showCache = new Map<string, OllamaShowCacheEntry>();

  async healthCheck(config: ConnectorConfig): Promise<HealthCheckResult> {
    const baseUrl = this.resolveBaseUrl(config.baseUrl);
    this.logger.debug(`healthCheck: checking Ollama health at ${baseUrl}`);
    const start = Date.now();

    try {
      const response = await httpGet<OllamaModelsResponse>({
        url: `${baseUrl}/tags`,
        headers: this.buildHeaders(config.apiKey),
        // The base URL comes from an operator-edited connector row, so it is
        // on no static allowlist; the destination is declared explicitly here.
        allowedHosts: declaredHost(baseUrl),
      });

      const latencyMs = Date.now() - start;

      return response.ok
        ? { status: ConnectorStatus.HEALTHY, latencyMs }
        : {
            status: ConnectorStatus.DOWN,
            latencyMs,
            errorMessage: `Ollama returned status ${String(response.status)}`,
          };
    } catch (error: unknown) {
      const latencyMs = Date.now() - start;
      const errorMsg =
        error instanceof Error ? error.message : 'Unknown error connecting to Ollama';
      return {
        status: ConnectorStatus.DOWN,
        latencyMs,
        errorMessage: errorMsg,
      };
    }
  }

  async syncModels(config: ConnectorConfig): Promise<NormalizedModel[]> {
    const baseUrl = this.resolveBaseUrl(config.baseUrl);
    this.logger.log(`syncModels: syncing Ollama models from ${baseUrl}`);

    const cloudModels = await this.withShownModelFacts(
      baseUrl,
      config.apiKey,
      await this.fetchCloudModels(baseUrl, config.apiKey),
    );
    const maxModels =
      config.catalogMaxModels ?? connectorSettingsRegistry.settings.ollamaCatalogMaxModels.default;
    const publicModels = await this.fetchPublicCatalog(cloudModels, maxModels);

    const merged: NormalizedModel[] = [];
    const seenKeys = new Set<string>();
    for (const model of [...cloudModels, ...publicModels]) {
      if (!seenKeys.has(model.modelKey)) {
        seenKeys.add(model.modelKey);
        merged.push(model);
      }
    }

    this.logger.log(
      `syncModels: cloud=${String(cloudModels.length)} public=${String(publicModels.length)} total=${String(merged.length)}`,
    );
    if (merged.length > maxModels) {
      this.logger.warn(
        `syncModels: ${String(merged.length - maxModels)} of ${String(merged.length)} models left out, the limit is ${String(maxModels)} (setting connector.ollamaCatalogMaxModels)`,
      );
    }
    return merged.slice(0, maxModels);
  }

  private async fetchCloudModels(baseUrl: string, apiKey: string): Promise<NormalizedModel[]> {
    try {
      const response = await httpGet<OllamaModelsResponse>({
        url: `${baseUrl}/tags`,
        headers: this.buildHeaders(apiKey),
        // The base URL comes from an operator-edited connector row, so it is
        // on no static allowlist; the destination is declared explicitly here.
        allowedHosts: declaredHost(baseUrl),
      });
      if (!response.ok) {
        this.logger.warn(`fetchCloudModels: status=${String(response.status)} - skipping cloud`);
        return [];
      }
      const models = response.data.models ?? [];
      return models.map((model) =>
        this.buildNormalizedModel(model.name, model.name, parseOllamaCapabilities(model)),
      );
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'unknown error';
      this.logger.warn(`fetchCloudModels: failed - ${msg}`);
      return [];
    }
  }

  /**
   * Fills what the list left out from the provider's own `/api/show`: a missing
   * window (`<arch>.context_length`) and a missing capability list (a local
   * Ollama's `/api/tags` has none). The curated window table keeps precedence,
   * and a model the list already answered in full is never looked up. Bounded:
   * OLLAMA_SHOW_CONCURRENCY calls in flight, a short per-call timeout, at most
   * OLLAMA_SHOW_MAX_LOOKUPS_PER_SYNC network lookups and an overall time budget.
   * Results (and failures, for a shorter time) are cached. Never throws: an
   * unanswered lookup leaves the window unknown and vision unreported.
   */
  private async withShownModelFacts(
    baseUrl: string,
    apiKey: string,
    models: NormalizedModel[],
  ): Promise<NormalizedModel[]> {
    const now = Date.now();
    const deadline = now + OLLAMA_SHOW_SYNC_BUDGET_MS;
    const known = new Map<string, OllamaShownFacts>();
    const pending = new Set<string>();

    for (const model of models.filter((candidate) => this.needsShow(candidate))) {
      const cached = this.showCache.get(this.showCacheKey(baseUrl, model.modelKey));
      if (cached !== undefined && cached.expiresAt > now) {
        known.set(model.modelKey, cached);
      } else {
        pending.add(model.modelKey);
      }
    }

    const cachedCount = known.size;
    const lookups = [...pending].slice(0, OLLAMA_SHOW_MAX_LOOKUPS_PER_SYNC);
    // A lookup the budget skips is not cached: it is simply tried next sync.
    const results = await mapWithConcurrency(
      lookups,
      OLLAMA_SHOW_CONCURRENCY,
      async (modelKey): Promise<[string, OllamaShownFacts | undefined]> => [
        modelKey,
        Date.now() >= deadline ? undefined : await this.lookupShownFacts(baseUrl, apiKey, modelKey),
      ],
    );
    for (const [modelKey, facts] of results) {
      if (facts !== undefined) {
        known.set(modelKey, facts);
      }
    }

    const filled = models.map((model) => this.applyShownFacts(model, known.get(model.modelKey)));
    const unreported = filled.filter((model) => model.capabilities.visionUnreported === true);
    this.logger.log(
      `withShownModelFacts: cached=${String(cachedCount)} lookedUp=${String(lookups.length)} overCap=${String(pending.size - lookups.length)} visionUnreported=${String(unreported.length)}`,
    );
    return filled;
  }

  private needsShow(model: NormalizedModel): boolean {
    return (
      model.capabilities.maxContextTokens === undefined ||
      model.capabilities.visionUnreported === true ||
      model.capabilities.effortUnreported === true
    );
  }

  /** What the list already said stands; `/api/show` only fills what it left out. */
  private applyShownFacts(
    model: NormalizedModel,
    facts: OllamaShownFacts | undefined,
  ): NormalizedModel {
    if (facts === undefined) {
      return model;
    }
    const { visionUnreported, effortUnreported: _asked, ...listed } = model.capabilities;
    const vision =
      visionUnreported === true
        ? ollamaVisionFields(facts.capabilities)
        : { supportsVision: listed.supportsVision };
    const tokens = listed.maxContextTokens ?? facts.tokens;
    return {
      ...model,
      capabilities: {
        ...listed,
        ...vision,
        ...(tokens === undefined ? {} : { maxContextTokens: tokens }),
        ...(facts.effortValues === undefined ? {} : { effortValues: facts.effortValues }),
      },
    };
  }

  private async lookupShownFacts(
    baseUrl: string,
    apiKey: string,
    modelKey: string,
  ): Promise<OllamaShownFacts> {
    let facts: OllamaShownFacts = { tokens: undefined, capabilities: undefined };
    try {
      const response = await httpPost<unknown>({
        url: `${baseUrl}/show`,
        headers: this.buildHeaders(apiKey),
        // The base URL comes from an operator-edited connector row, so it is
        // on no static allowlist; the destination is declared explicitly here.
        allowedHosts: declaredHost(baseUrl),
        timeoutMs: OLLAMA_SHOW_TIMEOUT_MS,
        body: { model: modelKey },
      });
      if (response.ok) {
        facts = {
          tokens: parseOllamaContextLength(response.data),
          capabilities: parseOllamaCapabilities(response.data),
          effortValues: parseOllamaEffortValues(response.data),
        };
      } else {
        this.logger.debug(
          `lookupShownFacts: ${modelKey} status=${String(response.status)} - nothing learned`,
        );
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'unknown error';
      this.logger.debug(`lookupShownFacts: ${modelKey} failed - ${message}`);
    }
    const answered = facts.tokens !== undefined || facts.capabilities !== undefined;
    this.showCache.set(this.showCacheKey(baseUrl, modelKey), {
      ...facts,
      expiresAt: Date.now() + (answered ? OLLAMA_SHOW_CACHE_TTL_MS : OLLAMA_SHOW_FAILURE_RETRY_MS),
    });
    return facts;
  }

  private showCacheKey(baseUrl: string, modelKey: string): string {
    return `${baseUrl}\n${modelKey}`;
  }

  getCapabilities(): ProviderCapabilities {
    return {
      supportsStreaming: true,
      // Provider-level capability: Ollama's `/api/chat` accepts `tools` and
      // returns `message.tool_calls`. Whether a *given model* honours them is a
      // per-model question answered in buildNormalizedModel. Reporting false
      // here made the whole provider look tool-less and is what kept
      // capability-aware routing from ever selecting an Ollama agent lane.
      supportsTools: true,
      supportsVision: false,
    };
  }

  private resolveBaseUrl(configured: string | undefined): string {
    const trimmed = configured?.trim();
    if (trimmed === undefined || trimmed.length === 0) {
      return OLLAMA_CLOUD_API_BASE_URL;
    }

    const normalized = trimTrailingSlashes(trimmed);
    const isLocalhost = OLLAMA_LOCALHOST_PATTERNS.some((pattern) => normalized.includes(pattern));
    if (isLocalhost) {
      return OLLAMA_CLOUD_API_BASE_URL;
    }

    let hostname: string;
    try {
      const withScheme = normalized.startsWith('http') ? normalized : `https://${normalized}`;
      hostname = new URL(withScheme).hostname;
    } catch {
      hostname = '';
    }
    if (hostname === 'ollama.com' || hostname.endsWith('.ollama.com')) {
      if (normalized.endsWith('/api')) {
        return normalized;
      }
      return normalized.endsWith('/v1') ? normalized.replace(/\/v1$/, '/api') : `${normalized}/api`;
    }

    return normalized;
  }

  private buildHeaders(apiKey: string): Record<string, string> | undefined {
    return apiKey.trim().length === 0
      ? undefined
      : {
          Authorization: `Bearer ${apiKey}`,
        };
  }

  /**
   * Runs the deterministic native-tool probe against one exact model (§9.2).
   *
   * This is what turns an ADVERTISED claim into PROVEN or FAILED. It costs one
   * small inference call, which is exactly why it is NOT run during syncModels:
   * a ~250-model catalog would mean 250 inference calls per sync. It is invoked
   * on demand instead, and the result is cached against the model identity.
   *
   * Never throws. A probe that cannot complete is itself evidence — it returns
   * a FAILED result with a stable code rather than propagating an error that
   * would look like a broken connector.
   */
  async probeToolCapability(
    config: ConnectorConfig,
    modelKey: string,
  ): Promise<ModelBehaviorProbeResult> {
    const baseUrl = this.resolveBaseUrl(config.baseUrl);
    const startedAt = Date.now();
    this.logger.debug(`probeToolCapability: probing ${modelKey} at ${baseUrl}`);

    try {
      const response = await httpPost<OllamaProbeChatResponse>({
        url: `${baseUrl}/chat`,
        headers: this.buildHeaders(config.apiKey),
        // The base URL comes from an operator-edited connector row, so it is
        // on no static allowlist; the destination is declared explicitly here.
        allowedHosts: declaredHost(baseUrl),
        timeoutMs: OLLAMA_TOOL_PROBE_TIMEOUT_MS,
        body: {
          model: modelKey,
          messages: [{ role: 'user', content: OLLAMA_TOOL_PROBE_PROMPT }],
          tools: [OLLAMA_TOOL_PROBE_TOOL],
          stream: false,
          options: OLLAMA_TOOL_PROBE_OPTIONS,
        },
      });

      if (!response.ok) {
        return this.probeFailure(startedAt, OLLAMA_TOOL_PROBE_FAILURE_REQUEST);
      }

      const calls = response.data.message?.tool_calls ?? [];
      if (calls.length === 0) {
        // The model answered in prose instead of calling. That is precisely
        // the drift this whole feature exists to prevent, and here it is
        // caught before any agent run depends on it.
        return this.probeFailure(startedAt, OLLAMA_TOOL_PROBE_FAILURE_NO_CALL);
      }
      if (calls[0]?.function?.name !== OLLAMA_TOOL_PROBE_TOOL.function.name) {
        // Emitting a call for a tool that was never offered is worse than
        // emitting none — it means names cannot be trusted for dispatch.
        return this.probeFailure(startedAt, OLLAMA_TOOL_PROBE_FAILURE_WRONG_TOOL);
      }

      this.logger.log(`probeToolCapability: ${modelKey} PROVEN tool-capable`);
      return {
        probeId: OLLAMA_TOOL_PROBE_ID,
        passed: true,
        checkedAt: new Date().toISOString(),
        durationMs: Date.now() - startedAt,
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'unknown error';
      this.logger.warn(`probeToolCapability: ${modelKey} probe errored — ${message}`);
      return this.probeFailure(startedAt, OLLAMA_TOOL_PROBE_FAILURE_REQUEST);
    }
  }

  private probeFailure(startedAt: number, failureCode: string): ModelBehaviorProbeResult {
    return {
      probeId: OLLAMA_TOOL_PROBE_ID,
      passed: false,
      checkedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
      failureCode,
    };
  }

  private buildNormalizedModel(
    modelKey: string,
    displayName: string,
    listedCapabilities: readonly string[] | undefined,
  ): NormalizedModel {
    const metadata = resolveOllamaCloudModelMetadata(modelKey);
    return {
      modelKey,
      displayName,
      lifecycle: ModelLifecycle.ACTIVE,
      capabilities: {
        supportsStreaming: true,
        supportsTools: isOllamaToolCapableModel(modelKey),
        // Carry the provenance, not just the verdict. A curated-list match and
        // a successful behavioural probe both yield `true`; routing has to be
        // able to tell them apart before staking an agent run on either.
        toolEvidence: {
          source: CapabilityEvidenceSource.PROVIDER_ADVERTISED,
          confidence: CapabilityConfidence.ADVERTISED,
          checkedAt: new Date().toISOString(),
          rationale: describeOllamaToolCapability(modelKey),
        },
        ...ollamaVisionFields(listedCapabilities),
        ...(listedCapabilities?.includes(OLLAMA_THINKING_CAPABILITY) === true
          ? { effortUnreported: true as const }
          : {}),
        supportsAudio: false,
        supportsVideoInput: false,
        supportsStructuredOutput: false,
        ...(metadata.contextTokens > 0 ? { maxContextTokens: metadata.contextTokens } : {}),
        // No maxOutputTokens, on purpose (ADR-125): Ollama publishes no output
        // ceiling (/api/tags has none; /api/show model_info only has the input
        // `<arch>.context_length`; `num_predict` is a default, not a maximum).
        // Ollama Cloud's ceiling is learned from its own refusal instead.
      },
      usage: metadata.usage,
    };
  }

  private parseLibrarySlugs(html: string): string[] {
    const seen = new Set<string>();
    const slugs: string[] = [];
    for (const match of html.matchAll(OLLAMA_CATALOG_LIBRARY_LINK_REGEX)) {
      const slug = match[1];
      if (slug !== undefined && !seen.has(slug)) {
        seen.add(slug);
        slugs.push(slug);
      }
    }
    return slugs;
  }

  private async fetchSlugs(url: string): Promise<string[]> {
    try {
      const response = await httpGetText({
        url,
        headers: { 'User-Agent': OLLAMA_CATALOG_USER_AGENT },
        // `url` is always OLLAMA_CATALOG_CLOUD_URL or
        // OLLAMA_CATALOG_POPULAR_URL, compile-time constants rather than
        // operator input. Their host is in neither the environment nor
        // EXTERNAL_ENDPOINT_HOSTS, so this call declares its own
        // destination: the documented pattern for a constant destination.
        allowedHosts: declaredHost(url),
      });
      if (!response.ok) {
        this.logger.warn(`fetchSlugs: ${url} returned status ${String(response.status)}`);
        return [];
      }
      const slugs = this.parseLibrarySlugs(response.data);
      this.logger.debug(`fetchSlugs: ${url} parsed ${String(slugs.length)} slugs`);
      return slugs;
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'unknown error';
      this.logger.warn(`fetchSlugs: ${url} failed - ${msg}`);
      return [];
    }
  }

  private async fetchPublicCatalog(
    cloudModels: NormalizedModel[],
    maxModels: number,
  ): Promise<NormalizedModel[]> {
    const [cloudSlugs, popularSlugs] = await Promise.all([
      this.fetchSlugs(OLLAMA_CATALOG_CLOUD_URL),
      this.fetchSlugs(OLLAMA_CATALOG_POPULAR_URL),
    ]);

    const models: NormalizedModel[] = [];
    const seenKeys = new Set<string>();
    const taggedModelsBySlug = this.groupModelsBySlug(cloudModels);

    for (const slug of [...popularSlugs, ...cloudSlugs]) {
      if (models.length >= maxModels) {
        this.logger.warn(
          `fetchPublicCatalog: stopped at ${String(maxModels)} models, the rest of the listing is left out (setting connector.ollamaCatalogMaxModels)`,
        );
        break;
      }

      const taggedModels = taggedModelsBySlug.get(slug) ?? [];
      for (const model of taggedModels) {
        if (models.length >= maxModels) {
          break;
        }
        if (!seenKeys.has(model.modelKey)) {
          seenKeys.add(model.modelKey);
          models.push(model);
        }
      }
    }

    this.logger.log(
      `fetchPublicCatalog: cloud=${String(cloudSlugs.length)} popular=${String(popularSlugs.length)} merged=${String(models.length)}`,
    );
    return models.slice(0, maxModels);
  }

  private groupModelsBySlug(models: NormalizedModel[]): Map<string, NormalizedModel[]> {
    const grouped = new Map<string, NormalizedModel[]>();

    for (const model of models) {
      const slug = this.extractSlug(model.modelKey);
      const existing = grouped.get(slug) ?? [];
      existing.push(model);
      grouped.set(slug, existing);
    }

    return grouped;
  }

  private extractSlug(modelKey: string): string {
    return modelKey.split(':')[0]?.trim().toLowerCase() ?? modelKey.trim().toLowerCase();
  }
}
