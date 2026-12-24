import { Logger } from '@nestjs/common';
import { withGatewayHeaders } from '../../utilities/gateway-headers.utility';
import { type ConnectorCreditHeadroomFormat, type ConnectorPreset } from '@claw/shared-types';
import { declaredHost, resolvePresetBaseUrl, resolvePresetEndpoint } from '@claw/shared-utilities';
import { ConnectorStatus } from '../../../../generated/prisma';
import { httpGet, httpPost } from '../../../../common/utilities/http.utility';
import { type HttpDestination } from '../../../../common/types/http.types';
import {
  PRESET_CHAT_COMPLETIONS_PATH,
  PRESET_HEALTH_PROBE_MAX_TOKENS,
  PRESET_HEALTH_PROBE_PROMPT,
  PRESET_MODEL_KEY_MAX_LENGTH,
} from '../../constants/openai-compatible.constants';
import { DEFAULT_PROVIDER_AUTH_HEADER } from '../../constants/provider-auth-header.constants';
import { type ProviderAuthHeader } from '../../types/provider-auth-header.types';
import { buildAuthHeaderValue } from '../../utilities/provider-auth-header.utility';
import { presetMediaKind } from '../../utilities/preset-media-kind.utility';
import { type HealthCheckResult, type NormalizedModel } from '../../types/connectors.types';
import { type ProviderCreditHeadroom } from '../../types/credit-headroom.types';
import {
  CREDIT_HEADROOM_TIMEOUT_MS,
  UNKNOWN_CREDIT_HEADROOM,
} from '../../constants/credit-headroom.constants';
import {
  combineCreditHeadroom,
  parseCreditHeadroom,
} from '../../utilities/credit-headroom.utility';
import {
  isPresetChatModel,
  parsePresetModelList,
  staticPresetModels,
  toNormalizedPresetMediaModel,
  toNormalizedPresetModel,
} from '../../utilities/preset-model-list.utility';
import {
  type ConnectorConfig,
  type ProviderAdapter,
  type ProviderCapabilities,
} from '../provider-adapter.interface';

const logger = new Logger('OpenAICompatibleAdapter');

/**
 * One adapter for every OpenAI-compatible preset (ADR-117).
 *
 * Everything provider-specific — base URL, model-list endpoint and shape,
 * health endpoint, static catalogue, tool and vision rules — comes from the
 * preset. DeepSeek and Grok predate the registry and keep their own adapters;
 * a new OpenAI-compatible provider is a registry entry, never a new class.
 *
 * No `probeToolCapability`: a behavioural probe sends a real tool-bearing
 * completion on the administrator's paid key. Until that spend is an explicit
 * choice, the manager reports these models as unprobed rather than proven.
 */
export class OpenAICompatibleAdapter implements ProviderAdapter {
  /**
   * `publicBaseUrl` is a provider definition's base URL, accepted only as public https. While
   * a request still goes to that host it must resolve to public addresses; a connector that
   * overrides it with its own base keeps the connector rule (private allowed).
   */
  constructor(
    private readonly preset: ConnectorPreset,
    private readonly authHeader: ProviderAuthHeader = DEFAULT_PROVIDER_AUTH_HEADER,
    private readonly publicBaseUrl?: string,
  ) {}

  async healthCheck(config: ConnectorConfig): Promise<HealthCheckResult> {
    const start = Date.now();
    try {
      const baseUrl = resolvePresetBaseUrl(this.preset, config.baseUrl, config.accountId);
      const status = await this.probe(baseUrl, config);
      const latencyMs = Date.now() - start;
      if (status >= 200 && status < 300) {
        logger.debug(`healthCheck: ${this.preset.key} healthy latencyMs=${String(latencyMs)}`);
        return { status: ConnectorStatus.HEALTHY, latencyMs };
      }
      return {
        status: ConnectorStatus.DOWN,
        latencyMs,
        errorMessage: `${this.preset.displayName} API returned status ${String(status)}`,
      };
    } catch (error: unknown) {
      const errorMessage =
        error instanceof Error
          ? error.message
          : `Unknown error connecting to ${this.preset.displayName}`;
      logger.debug(`healthCheck: ${this.preset.key} failed — ${errorMessage}`);
      return { status: ConnectorStatus.DOWN, latencyMs: Date.now() - start, errorMessage };
    }
  }

  async syncModels(config: ConnectorConfig): Promise<NormalizedModel[]> {
    if (this.preset.modelsEndpoint === null) {
      logger.log(
        `syncModels: ${this.preset.key} has no list endpoint — using ${String(this.preset.staticModels.length)} documented models`,
      );
      return staticPresetModels(this.preset);
    }
    const baseUrl = resolvePresetBaseUrl(this.preset, config.baseUrl, config.accountId);
    const url = resolvePresetEndpoint(this.preset.modelsEndpoint, baseUrl, config.accountId);
    logger.log(`syncModels: syncing ${this.preset.key} models`);
    const response = await httpGet<unknown>({
      ...this.destination(url),
      headers: this.authHeaders(config),
    });
    if (!response.ok) {
      throw new Error(
        `Failed to fetch ${this.preset.displayName} models: HTTP ${String(response.status)}`,
      );
    }
    const entries = parsePresetModelList(this.preset.modelsResponseFormat, response.data);
    const keepable = entries.filter((entry) => entry.id.length <= PRESET_MODEL_KEY_MAX_LENGTH);
    const chatModels = keepable.filter((entry) => isPresetChatModel(entry));
    const mediaModels = keepable.flatMap((entry) => {
      const kind = isPresetChatModel(entry) ? null : presetMediaKind(entry);
      return kind === null ? [] : [toNormalizedPresetMediaModel(entry, this.preset, kind)];
    });
    logger.log(
      `syncModels: ${this.preset.key} listed ${String(entries.length)} models, ${String(chatModels.length)} chat, ${String(mediaModels.length)} media`,
    );
    return [
      ...chatModels.map((entry) => toNormalizedPresetModel(entry, this.preset)),
      ...mediaModels,
    ];
  }

  // Provider-level flags are the fallback only; per-model truth comes from
  // syncModels. Vision is claimed only where the preset names vision SKUs.
  getCapabilities(): ProviderCapabilities {
    return {
      supportsStreaming: true,
      supportsTools: this.preset.supportsNativeTools,
      supportsVision: this.preset.visionModelPattern !== null,
    };
  }

  /**
   * How much the key can still spend, read from the preset's key-credit
   * endpoints in parallel (OpenRouter: `/key` and `/credits`).
   *
   * Never throws and never guesses: a failed, refused or timed-out endpoint
   * contributes nothing, and when nothing was read the answer is
   * `{ known: false }` — chat-service then sends no pre-flight cap and the
   * provider's own 402 (retried once) is the backstop.
   */
  async getCreditHeadroom(config: ConnectorConfig): Promise<ProviderCreditHeadroom> {
    const declared = this.preset.creditHeadroom;
    if (declared === null) {
      return UNKNOWN_CREDIT_HEADROOM;
    }
    try {
      const baseUrl = resolvePresetBaseUrl(this.preset, config.baseUrl, config.accountId);
      const readings = await Promise.all(
        declared.endpoints.map((endpoint) =>
          this.readCreditEndpoint(
            resolvePresetEndpoint(endpoint, baseUrl, config.accountId),
            config,
            declared.format,
          ),
        ),
      );
      return combineCreditHeadroom(readings);
    } catch (error: unknown) {
      const reason = error instanceof Error ? error.message : 'unknown';
      logger.warn(`getCreditHeadroom: ${this.preset.key} unreadable — ${reason}`);
      return UNKNOWN_CREDIT_HEADROOM;
    }
  }

  private async readCreditEndpoint(
    url: string,
    config: ConnectorConfig,
    format: ConnectorCreditHeadroomFormat,
  ): Promise<ProviderCreditHeadroom> {
    try {
      const response = await httpGet<unknown>({
        ...this.destination(url),
        headers: this.authHeaders(config),
        timeoutMs: CREDIT_HEADROOM_TIMEOUT_MS,
      });
      if (!response.ok) {
        // Status only: a credit endpoint's body can carry account details.
        logger.debug(
          `readCreditEndpoint: ${this.preset.key} status=${String(response.status)} — ignored`,
        );
        return UNKNOWN_CREDIT_HEADROOM;
      }
      return parseCreditHeadroom(format, response.data);
    } catch (error: unknown) {
      const reason = error instanceof Error ? error.name : 'unknown';
      logger.debug(`readCreditEndpoint: ${this.preset.key} failed (${reason}) — ignored`);
      return UNKNOWN_CREDIT_HEADROOM;
    }
  }

  private async probe(baseUrl: string, config: ConnectorConfig): Promise<number> {
    if (this.preset.healthCheckEndpoint !== null) {
      const url = resolvePresetEndpoint(this.preset.healthCheckEndpoint, baseUrl, config.accountId);
      const response = await httpGet<unknown>({
        ...this.destination(url),
        headers: this.authHeaders(config),
      });
      return response.status;
    }
    const url = `${baseUrl}${PRESET_CHAT_COMPLETIONS_PATH}`;
    const response = await httpPost<unknown>({
      ...this.destination(url),
      headers: this.authHeaders(config),
      body: {
        model: this.preset.staticModels[0],
        max_tokens: PRESET_HEALTH_PROBE_MAX_TOKENS,
        messages: [{ role: 'user', content: PRESET_HEALTH_PROBE_PROMPT }],
      },
    });
    return response.status;
  }

  /**
   * Operator-editable base URL (or the preset's absolute list URL): on no static allowlist,
   * so the destination is declared for this call.
   */
  private destination(url: string): HttpDestination {
    const publicHosts = declaredHost(this.publicBaseUrl ?? '');
    return {
      url,
      allowedHosts: declaredHost(url),
      publicOnly: [...declaredHost(url)].some((host) => publicHosts.has(host)),
    };
  }

  // The key is sent only when there is one: a public list endpoint answers
  // without it, and a key-scoped health endpoint then refuses — which is the
  // correct health result for a connector saved without a key.
  private authHeaders(config: ConnectorConfig): Record<string, string> {
    return withGatewayHeaders(
      config.apiKey.length > 0
        ? { [this.authHeader.name]: buildAuthHeaderValue(this.authHeader, config.apiKey) }
        : {},
      config.gatewayHeaders,
    );
  }
}
