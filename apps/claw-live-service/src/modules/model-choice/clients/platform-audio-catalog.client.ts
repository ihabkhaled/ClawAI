import { Injectable, Logger } from '@nestjs/common';
import { HttpMethod } from '@claw/shared-types';
import { declaredHost, httpRequest, modelMatchKey } from '@claw/shared-utilities';

import { AppConfig } from '../../../app/config/app.config';
import { HIGHLIGHT_MODELS_SNAPSHOT_PATH } from '../../highlights/models/constants/highlight-models.constants';
import { highlightSnapshotSchema } from '../../highlights/models/schemas/highlight-model-service.schema';
import {
  PLATFORM_AUDIO_CATALOG_TIMEOUT_MS,
  PLATFORM_AUDIO_INPUT_MODALITY,
} from '../constants/platform-speech.constants';

/**
 * Which catalog models hear audio, read from the same connector-service snapshot file-service walks
 * (`modalitiesIn` carries `AUDIO` when the model's own flag or heuristic says so). Null on an outage:
 * a new speech entry is then refused, never accepted unchecked.
 */
@Injectable()
export class PlatformAudioCatalogClient {
  private readonly logger = new Logger(PlatformAudioCatalogClient.name);

  /** The catalog keys (`modelMatchKey`) of the models that hear audio. */
  async audioKeys(): Promise<Set<string> | null> {
    const base = AppConfig.get().CONNECTOR_SERVICE_URL;
    try {
      const response = await httpRequest<unknown>({
        url: `${base}${HIGHLIGHT_MODELS_SNAPSHOT_PATH}`,
        method: HttpMethod.GET,
        headers: { Authorization: `Service ${AppConfig.get().INTER_SERVICE_AUTH_TOKEN}` },
        timeoutMs: PLATFORM_AUDIO_CATALOG_TIMEOUT_MS,
        allowedHosts: declaredHost(base),
      });
      const parsed = response.ok ? highlightSnapshotSchema.safeParse(response.data) : null;
      return parsed?.success === true
        ? new Set(
            parsed.data.models
              .filter(
                (entry) => entry.modalitiesIn?.includes(PLATFORM_AUDIO_INPUT_MODALITY) === true,
              )
              .map((entry) => modelMatchKey(entry.provider, entry.modelKey)),
          )
        : null;
    } catch {
      this.logger.warn('connector-service unreachable for the audio catalog');
      return null;
    }
  }
}
