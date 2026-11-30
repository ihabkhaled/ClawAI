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
  highlightSnapshotSchema,
} from '../schemas/highlight-model-service.schema';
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
