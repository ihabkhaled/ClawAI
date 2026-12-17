import { Module } from '@nestjs/common';

import { DeepJobSocialSearchPort } from '../deep-research/ports/deep-job-social-search.port';
import { SearchProviderTryController } from './controllers/search-provider-try.controller';
import { SearchModule } from '../search/search.module';
import { ProviderTryService } from './services/provider-try.service';
import { PlatformReadService } from './services/platform-read.service';
import { DeepJobSocialAdapter } from './services/deep-job-social.adapter';
import { SocialSearchService } from './services/social-search.service';
import { VendorReadService } from './services/vendor-read.service';
import { VendorCoreModule } from './vendor-core.module';

/** Paid vendor reads of public content for Deep research jobs (ADR-309): the platform-content step and social search. */
@Module({
  imports: [SearchModule, VendorCoreModule],
  controllers: [SearchProviderTryController],
  providers: [
    VendorReadService,
    ProviderTryService,
    PlatformReadService,
    SocialSearchService,
    DeepJobSocialAdapter,
    // The job's social round (dr-discovery) asks this port; the adapter keeps the vendor money under the job's cap.
    { provide: DeepJobSocialSearchPort, useExisting: DeepJobSocialAdapter },
  ],
  exports: [
    PlatformReadService,
    SocialSearchService,
    VendorReadService,
    DeepJobSocialAdapter,
    DeepJobSocialSearchPort,
  ],
})
export class VendorReadModule {}
