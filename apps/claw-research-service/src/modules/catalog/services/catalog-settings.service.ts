import { Injectable } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { researchSettingsRegistry } from '../../tunable-settings/settings/research.settings';
import type { CatalogReadLimits } from '../types/catalog-reader.types';

/** The four registry numbers of the catalogue (rule 76), read through the shared cached reader. */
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
}
