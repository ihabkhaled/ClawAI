import { Global, Module } from '@nestjs/common';

import {
  HIGHLIGHT_PULL_MEDIA_PORT,
  HIGHLIGHT_TIKTOK_PORT,
} from '../contracts/constants/highlight-tokens.constants';
import { HighlightAccessService } from '../shared/services/highlight-access.service';
import { HighlightSecretSealerService } from '../shared/services/highlight-secret-sealer.service';
import { HighlightGoogleHttpClient } from '../youtube/clients/highlight-google-http.client';
import { HighlightOauthStateRepository } from '../youtube/repositories/highlight-oauth-state.repository';
import { HighlightPublishSourceRepository } from '../youtube/repositories/highlight-publish-source.repository';
import { HighlightTiktokHoldAdapter } from './adapters/highlight-tiktok-hold.adapter';
import { HighlightTiktokClient } from './clients/highlight-tiktok.client';
import {
  HIGHLIGHT_DEFAULT_TIKTOK_ENDPOINTS,
  HIGHLIGHT_DEFAULT_TIKTOK_TIMINGS,
  HIGHLIGHT_TIKTOK_ENDPOINTS,
  HIGHLIGHT_TIKTOK_TIMINGS,
} from './constants/highlight-tiktok.constants';
import { HighlightTiktokAccountsController } from './controllers/highlight-tiktok-accounts.controller';
import { HighlightTiktokAppController } from './controllers/highlight-tiktok-app.controller';
import { HighlightTiktokPostsController } from './controllers/highlight-tiktok-posts.controller';
import { HighlightTiktokAccountRepository } from './repositories/highlight-tiktok-account.repository';
import { HighlightTiktokAppRepository } from './repositories/highlight-tiktok-app.repository';
import { HighlightTiktokClipFileRepository } from './repositories/highlight-tiktok-clip-file.repository';
import { HighlightTiktokPostRepository } from './repositories/highlight-tiktok-post.repository';
import { HighlightTiktokAccountService } from './services/highlight-tiktok-account.service';
import { HighlightTiktokAdmissionService } from './services/highlight-tiktok-admission.service';
import { HighlightTiktokAppService } from './services/highlight-tiktok-app.service';
import { HighlightTiktokConnectService } from './services/highlight-tiktok-connect.service';
import { HighlightTiktokCreatorService } from './services/highlight-tiktok-creator.service';
import { HighlightTiktokGateService } from './services/highlight-tiktok-gate.service';
import { HighlightTiktokPortService } from './services/highlight-tiktok-port.service';
import { HighlightTiktokPostService } from './services/highlight-tiktok-post.service';
import { HighlightTiktokPublisherService } from './services/highlight-tiktok-publisher.service';
import { HighlightTiktokPullMediaService } from './services/highlight-tiktok-pull-media.service';
import { HighlightTiktokReleaseService } from './services/highlight-tiktok-release.service';
import { HighlightTiktokScheduleService } from './services/highlight-tiktok-schedule.service';
import { HighlightTiktokSenderService } from './services/highlight-tiktok-sender.service';
import { HighlightTiktokStatusService } from './services/highlight-tiktok-status.service';
import { HighlightTiktokTokenService } from './services/highlight-tiktok-token.service';

/**
 * Optional posting of clips to TikTok (ADR-314): the admin's TikTok app, OAuth, linked accounts,
 * the queue that posts each held clip at its time, and the signed address TikTok downloads it from.
 * @Global: delivery and retention use its two ports. It needs the YouTube and delivery modules.
 *
 * Off by default: it needs the feature on, no kill switch, an enabled TikTok app and
 * ENCRYPTION_KEY. Listing, disconnecting and cancelling always work. The clock runs only when
 * currentRoleRunsHighlightPublishing() (api and all).
 */
@Global()
@Module({
  controllers: [
    HighlightTiktokAccountsController,
    HighlightTiktokPostsController,
    HighlightTiktokAppController,
  ],
  providers: [
    { provide: HIGHLIGHT_TIKTOK_ENDPOINTS, useValue: HIGHLIGHT_DEFAULT_TIKTOK_ENDPOINTS },
    { provide: HIGHLIGHT_TIKTOK_TIMINGS, useValue: HIGHLIGHT_DEFAULT_TIKTOK_TIMINGS },
    HighlightGoogleHttpClient,
    HighlightOauthStateRepository,
    HighlightPublishSourceRepository,
    HighlightAccessService,
    HighlightSecretSealerService,
    HighlightTiktokClient,
    HighlightTiktokHoldAdapter,
    HighlightTiktokAccountRepository,
    HighlightTiktokAppRepository,
    HighlightTiktokClipFileRepository,
    HighlightTiktokPostRepository,
    HighlightTiktokAppService,
    HighlightTiktokGateService,
    HighlightTiktokTokenService,
    HighlightTiktokCreatorService,
    HighlightTiktokConnectService,
    HighlightTiktokAccountService,
    HighlightTiktokAdmissionService,
    HighlightTiktokScheduleService,
    HighlightTiktokReleaseService,
    HighlightTiktokPostService,
    HighlightTiktokSenderService,
    HighlightTiktokStatusService,
    HighlightTiktokPublisherService,
    HighlightTiktokPullMediaService,
    { provide: HIGHLIGHT_PULL_MEDIA_PORT, useExisting: HighlightTiktokPullMediaService },
    HighlightTiktokPortService,
    { provide: HIGHLIGHT_TIKTOK_PORT, useExisting: HighlightTiktokPortService },
  ],
  exports: [HIGHLIGHT_PULL_MEDIA_PORT, HIGHLIGHT_TIKTOK_PORT],
})
export class HighlightTiktokModule {}
