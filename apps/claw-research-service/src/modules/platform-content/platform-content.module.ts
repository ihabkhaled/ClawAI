import { Module } from '@nestjs/common';

import { HostReadLimiterService } from '../../common/services/host-read-limiter.service';
import { SearchModule } from '../search/search.module';
import { VendorReadModule } from '../vendor-read/vendor-read.module';
import { PLATFORM_CONTENT_ADAPTER_LIST } from './adapters';
import { PlatformContentScanClient } from './clients/platform-content-scan.client';
import { PLATFORM_CONTENT_ADAPTERS } from './constants/platform-content.constants';
import { PlatformContentInternalController } from './controllers/platform-content-internal.controller';
import { PlatformContentFallbackService } from './services/platform-content-fallback.service';
import { PlatformContentFetchService } from './services/platform-content-fetch.service';
import { PlatformContentSettingsService } from './services/platform-content-settings.service';
import { PlatformContentService } from './services/platform-content.service';

/** Platform content adapters: chat reads ONE public post, video or page as data (ADR-225, ADR-271). */
@Module({
  imports: [SearchModule, VendorReadModule],
  controllers: [PlatformContentInternalController],
  providers: [
    { provide: PLATFORM_CONTENT_ADAPTERS, useValue: PLATFORM_CONTENT_ADAPTER_LIST },
    PlatformContentScanClient,
    HostReadLimiterService,
    PlatformContentFetchService,
    PlatformContentFallbackService,
    PlatformContentSettingsService,
    PlatformContentService,
  ],
  exports: [PlatformContentService, PlatformContentScanClient],
})
export class PlatformContentModule {}
