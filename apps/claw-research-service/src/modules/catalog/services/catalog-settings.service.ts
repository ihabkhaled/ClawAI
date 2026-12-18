import { Injectable } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { researchSettingsRegistry } from '../../tunable-settings/settings/research.settings';
import { CATALOG_PROBE_MS_PER_SECOND } from '../constants/catalog.constants';
import type { CatalogReadLimits } from '../types/catalog-reader.types';
import type { CatalogNightlyProbeSettings, CatalogProbeRunLimits } from '../types/catalog.types';

/** The registry numbers of the catalogue and its probe runs (rule 76), read through the shared cached reader. */
@Injectable()
export class CatalogSettingsService {
  constructor(private readonly settings: CachedSettingsReader) {}

  readLimits(): CatalogReadLimits {
    const defined = researchSettingsRegistry.settings;
    return {
      maxItems: this.settings.get(defined.catalogFeedMaxItems),
      maxChars: this.settings.get(defined.catalogReaderMaxChars),
      maxAttempts: this.settings.get(defined.catalogReaderMaxAttempts),
    };
  }

  candidatesPerSource(): number {
    return this.settings.get(researchSettingsRegistry.settings.catalogCandidatesPerSource);
  }

  sourcesPerRequestMax(): number {
    return this.settings.get(researchSettingsRegistry.settings.catalogSourcesPerRequestMax);
  }

  probeRunLimits(): CatalogProbeRunLimits {
    const defined = researchSettingsRegistry.settings;
    return {
      concurrency: this.settings.get(defined.catalogProbeConcurrency),
      pauseMs: this.settings.get(defined.catalogProbePauseMs),
      maxSources: this.settings.get(defined.catalogProbeMaxSources),
      sourceTimeoutMs:
        this.settings.get(defined.catalogProbeSourceTimeoutSeconds) * CATALOG_PROBE_MS_PER_SECOND,
    };
  }

  nightlyProbe(): CatalogNightlyProbeSettings {
    const defined = researchSettingsRegistry.settings;
    return {
      enabled: this.settings.get(defined.catalogProbeNightlyEnabled),
      sources: this.settings.get(defined.catalogProbeNightlySources),
      hourUtc: this.settings.get(defined.catalogProbeNightlyHourUtc),
    };
  }
}
