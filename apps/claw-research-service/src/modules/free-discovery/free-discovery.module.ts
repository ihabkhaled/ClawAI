import { Module } from '@nestjs/common';

import { TunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { CommonCrawlAdapter } from './adapters/common-crawl.adapter';
import { GdeltAdapter } from './adapters/gdelt.adapter';
import { MarginaliaAdapter } from './adapters/marginalia.adapter';
import { WaybackAdapter } from './adapters/wayback.adapter';
import { FreeDiscoveryService } from './services/free-discovery.service';

/** The free public discovery sources of Deep research jobs (GDELT, Marginalia, Common Crawl index, Wayback index). */
@Module({
  imports: [TunableSettingsModule],
  providers: [
    GdeltAdapter,
    MarginaliaAdapter,
    CommonCrawlAdapter,
    WaybackAdapter,
    FreeDiscoveryService,
  ],
  exports: [FreeDiscoveryService],
})
export class FreeDiscoveryModule {}
