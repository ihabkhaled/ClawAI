import { Module } from '@nestjs/common';

import { AppConfig } from '../../app/config/app.config';
import { AbuseSignalClient } from './clients/abuse-signal.client';
import { YTDLP_REMOTE_TARGET } from './constants/ytdlp-runner.constants';
import { HlsProxyController } from './controllers/hls-proxy.controller';
import { EgressProxyService } from './services/egress-proxy.service';
import { FixtureBroadcasterService } from './services/fixture-broadcaster.service';
import { HlsFetcherService } from './services/hls-fetcher.service';
import { HlsProxyService } from './services/hls-proxy.service';
import { RecordedVideoService } from './services/recorded-video.service';
import { ShareLinkService } from './services/share-link.service';
import { YtdlpRunnerService } from './services/ytdlp-runner.service';
import { ServerPullResolverService } from './services/server-pull-resolver.service';
import { SourceUrlGuardService } from './services/source-url-guard.service';
import { SourcesService } from './services/sources.service';

/** Source resolution, the SSRF guard, the HLS proxy and the fixture broadcaster (section 1). */
@Module({
  controllers: [HlsProxyController],
  providers: [
    SourcesService,
    AbuseSignalClient,
    SourceUrlGuardService,
    HlsFetcherService,
    HlsProxyService,
    FixtureBroadcasterService,
    ServerPullResolverService,
    RecordedVideoService,
    ShareLinkService,
    YtdlpRunnerService,
    EgressProxyService,
    { provide: YTDLP_REMOTE_TARGET, useFactory: () => AppConfig.ytdlpRemote() },
  ],
  exports: [
    EgressProxyService,
    ShareLinkService,
    SourcesService,
    FixtureBroadcasterService,
    HlsFetcherService,
    SourceUrlGuardService,
    ServerPullResolverService,
    RecordedVideoService,
  ],
})
export class SourcesModule {}
