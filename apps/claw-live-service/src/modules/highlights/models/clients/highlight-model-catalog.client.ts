import { Injectable, Logger } from '@nestjs/common';
import { type HighlightModelRef, HttpMethod } from '@claw/shared-types';
import { declaredHost, httpRequest, modelMatchKey } from '@claw/shared-utilities';

import { AppConfig } from '../../../../app/config/app.config';
import {
  HIGHLIGHT_CATALOG_MAX_MODEL_CHARS,
  HIGHLIGHT_CATALOG_MAX_PROVIDER_CHARS,
  HIGHLIGHT_CATALOG_TIMEOUT_MS,
  HIGHLIGHT_IMAGE_INPUT_MODALITY,
  HIGHLIGHT_MODELS_SNAPSHOT_PATH,
  HIGHLIGHT_VALIDATE_EXPOSED_PATH,
} from '../constants/highlight-models.constants';
import {
  highlightExposedSchema,
  highlightHealthSnapshotSchema,
  highlightSnapshotSchema,
} from '../schemas/highlight-model-service.schema';
import {
  HIGHLIGHT_CONNECTOR_DOWN_STATUS,
  HIGHLIGHT_HEALTH_SNAPSHOT_PATH,
  HIGHLIGHT_SNAPSHOT_CHAT_KIND,
  HIGHLIGHT_SNAPSHOT_EXPOSED,
  HIGHLIGHT_TEXT_MODALITY,
} from '../constants/highlight-fallback.constants';
import type { HighlightFallbackCatalog } from '../types/highlight-fallback.types';
import { highlightPickKey } from '../utilities/highlight-pick.utility';

/** connector-service's facts about a pick. Both answers are null on an outage: callers fail closed. */
@Injectable()
export class HighlightModelCatalogClient {
  private readonly logger = new Logger(HighlightModelCatalogClient.name);

  /** The pick keys connector-service offers to users right now. */
  async exposedKeys(picks: readonly HighlightModelRef[]): Promise<Set<string> | null> {
    // One over-long pair would make connector-service refuse the whole question.
    const askable = picks.filter(
      ({ provider, model }) =>
        provider.length <= HIGHLIGHT_CATALOG_MAX_PROVIDER_CHARS &&
        model.length <= HIGHLIGHT_CATALOG_MAX_MODEL_CHARS,
    );
    if (askable.length === 0) return new Set();
    const response = await this.call(HIGHLIGHT_VALIDATE_EXPOSED_PATH, HttpMethod.POST, {
      pairs: askable.map(({ provider, model }) => ({ provider, model })),
    });
    const parsed = highlightExposedSchema.safeParse(response);
    return parsed.success ? new Set(parsed.data.valid.map((pair) => highlightPickKey(pair))) : null;
  }

  /** The catalog keys (modelMatchKey) of the models that read images. */
  async visionKeys(): Promise<Set<string> | null> {
    const response = await this.call(HIGHLIGHT_MODELS_SNAPSHOT_PATH, HttpMethod.GET);
    const parsed = highlightSnapshotSchema.safeParse(response);
    return !parsed.success
      ? null
      : new Set(
          parsed.data.models
            .filter(
              (entry) => entry.modalitiesIn?.includes(HIGHLIGHT_IMAGE_INPUT_MODALITY) === true,
            )
            .map((entry) => modelMatchKey(entry.provider, entry.modelKey)),
        );
  }

  /**
   * The chat models an admin offers to users, with their published prices, and the connectors that
   * are DOWN: where a replacement for a failed pick is looked for (ADR-255). Null when the catalog
   * cannot be read; an unreadable health list only means no connector is excluded.
   */
  async fallbackCatalog(): Promise<HighlightFallbackCatalog | null> {
    const [snapshot, health] = await Promise.all([
      this.call(HIGHLIGHT_MODELS_SNAPSHOT_PATH, HttpMethod.GET),
      this.call(HIGHLIGHT_HEALTH_SNAPSHOT_PATH, HttpMethod.GET),
    ]);
    const parsed = highlightSnapshotSchema.safeParse(snapshot);
    if (!parsed.success) return null;
    const healthy = highlightHealthSnapshotSchema.safeParse(health);
    const downProviders = new Set(
      healthy.success
        ? healthy.data.connectors
            .filter((connector) => connector.status === HIGHLIGHT_CONNECTOR_DOWN_STATUS)
            .map((connector) => connector.provider.toUpperCase())
        : [],
    );
    const models = parsed.data.models
      .filter(
        (entry) =>
          entry.exposure === HIGHLIGHT_SNAPSHOT_EXPOSED &&
          entry.kind === HIGHLIGHT_SNAPSHOT_CHAT_KIND &&
          entry.mediaKind === undefined &&
          (entry.modalitiesOut === undefined ||
            entry.modalitiesOut.includes(HIGHLIGHT_TEXT_MODALITY)) &&
          entry.provider.length <= HIGHLIGHT_CATALOG_MAX_PROVIDER_CHARS &&
          entry.modelKey.length <= HIGHLIGHT_CATALOG_MAX_MODEL_CHARS,
      )
      .map((entry) => ({
        provider: entry.provider,
        model: entry.modelKey,
        supportsVision: entry.modalitiesIn?.includes(HIGHLIGHT_IMAGE_INPUT_MODALITY) === true,
        inputMicroUsd: entry.inputCostPerMTokMicroUsd ?? null,
        outputMicroUsd: entry.outputCostPerMTokMicroUsd ?? null,
      }));
    return { models, downProviders };
  }

  private async call(path: string, method: HttpMethod, body?: unknown): Promise<unknown> {
    const base = AppConfig.get().CONNECTOR_SERVICE_URL;
    try {
      const response = await httpRequest<unknown>({
        url: `${base}${path}`,
        method,
        headers: { Authorization: `Service ${AppConfig.get().INTER_SERVICE_AUTH_TOKEN}` },
        timeoutMs: HIGHLIGHT_CATALOG_TIMEOUT_MS,
        allowedHosts: declaredHost(base),
        ...(body === undefined ? {} : { body }),
      });
      return response.ok ? response.data : null;
    } catch {
      this.logger.warn(`connector-service unreachable path=${path}`);
      return null;
    }
  }
}
