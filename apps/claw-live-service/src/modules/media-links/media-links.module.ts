import { Module } from '@nestjs/common';

import { FileScanModule } from '../file-scan/file-scan.module';
import { SourcesModule } from '../sources/sources.module';
import { MediaLinkFileStoreClient } from './clients/media-link-file-store.client';
import { MediaLinksInternalController } from './controllers/media-links-internal.controller';
import { MediaLinkAssembleManager } from './managers/media-link-assemble.manager';
import { MediaLinkDownloadManager } from './managers/media-link-download.manager';
import { MediaLinkImageManager } from './managers/media-link-image.manager';
import { MediaLinkProbeManager } from './managers/media-link-probe.manager';
import { MediaLinkToolManager } from './managers/media-link-tool.manager';
import { MediaLinkQuotaRepository } from './repositories/media-link-quota.repository';
import { MediaLinkDescribeService } from './services/media-link-describe.service';
import { MediaLinkFetchService } from './services/media-link-fetch.service';
import { MediaLinkGateService } from './services/media-link-gate.service';
import { MediaLinkSlotsService } from './services/media-link-slots.service';

/**
 * A link pasted in chat, or found by chat's search, read with the platform registry, the egress
 * guard and the scan Live already has (ADR-271). Loaded by the API role only, never by the
 * highlight worker. What it exports is the same instances PlatformMediaModule downloads through, so
 * both share one set of slots, quotas and gates.
 */
@Module({
  imports: [SourcesModule, FileScanModule],
  controllers: [MediaLinksInternalController],
  providers: [
    MediaLinkDescribeService,
    MediaLinkFetchService,
    MediaLinkGateService,
    MediaLinkSlotsService,
    MediaLinkToolManager,
    MediaLinkProbeManager,
    MediaLinkDownloadManager,
    MediaLinkAssembleManager,
    MediaLinkImageManager,
    MediaLinkQuotaRepository,
    MediaLinkFileStoreClient,
  ],
  exports: [
    MediaLinkDescribeService,
    MediaLinkGateService,
    MediaLinkProbeManager,
    MediaLinkDownloadManager,
    MediaLinkAssembleManager,
    MediaLinkQuotaRepository,
    MediaLinkFileStoreClient,
  ],
})
export class MediaLinksModule {}
