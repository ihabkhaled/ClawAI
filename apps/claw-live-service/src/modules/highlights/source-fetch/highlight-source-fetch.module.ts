import { Global, Module } from '@nestjs/common';

import { HIGHLIGHT_SOURCE_FACTS_FALLBACK_PORT } from '../contracts/constants/highlight-tokens.constants';
import { HighlightSecretSealerService } from '../shared/services/highlight-secret-sealer.service';
import { HighlightSourceFetchClient } from './clients/highlight-source-fetch.client';
import { HighlightSourceFetchAdminController } from './controllers/highlight-source-fetch-admin.controller';
import { HighlightSourceFetchConfigRepository } from './repositories/highlight-source-fetch-config.repository';
import { HighlightSourceFetchDayRepository } from './repositories/highlight-source-fetch-day.repository';
import { HighlightSourceFetchConfigService } from './services/highlight-source-fetch-config.service';
import { HighlightSourceFetchPauseService } from './services/highlight-source-fetch-pause.service';
import { HighlightSourceFetchService } from './services/highlight-source-fetch.service';

/**
 * The paid fetch service for YouTube links our own server is refused on (ADR-302): the admin settings
 * (a sealed API token, quality, caps), the daily counter, the vendor client and the fallback itself.
 * API process only: the highlight worker never loads it and has no grant on its tables. It provides
 * and exports HIGHLIGHT_SOURCE_FACTS_FALLBACK_PORT; @Global, so no consumer imports it.
 *
 * Off by default: nothing is called until an admin enters a token and switches it on, and the
 * link-download switch (`youtubeDownloadEnabled`) still stops everything at once.
 */
@Global()
@Module({
  controllers: [HighlightSourceFetchAdminController],
  providers: [
    HighlightSecretSealerService,
    HighlightSourceFetchConfigRepository,
    HighlightSourceFetchDayRepository,
    HighlightSourceFetchConfigService,
    HighlightSourceFetchClient,
    HighlightSourceFetchPauseService,
    HighlightSourceFetchService,
    { provide: HIGHLIGHT_SOURCE_FACTS_FALLBACK_PORT, useExisting: HighlightSourceFetchService },
  ],
  exports: [
    HighlightSourceFetchConfigService,
    HighlightSourceFetchClient,
    HighlightSourceFetchService,
    HIGHLIGHT_SOURCE_FACTS_FALLBACK_PORT,
  ],
})
export class HighlightSourceFetchModule {}
