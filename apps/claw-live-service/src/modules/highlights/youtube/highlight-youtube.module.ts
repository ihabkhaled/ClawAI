import { Global, Module } from '@nestjs/common';

import { HIGHLIGHT_PUBLICATION_PORT } from '../contracts/constants/highlight-tokens.constants';
import { HighlightAccessService } from '../shared/services/highlight-access.service';
import { HighlightGoogleHttpClient } from './clients/highlight-google-http.client';
import { HighlightGoogleOauthClient } from './clients/highlight-google-oauth.client';
import { HighlightYoutubeApiClient } from './clients/highlight-youtube-api.client';
import { HighlightYoutubeUploadClient } from './clients/highlight-youtube-upload.client';
import {
  HIGHLIGHT_DEFAULT_GOOGLE_ENDPOINTS,
  HIGHLIGHT_DEFAULT_YOUTUBE_TIMINGS,
  HIGHLIGHT_YOUTUBE_ENDPOINTS,
  HIGHLIGHT_YOUTUBE_TIMINGS,
} from './constants/highlight-youtube.constants';
import { HighlightPublicationsController } from './controllers/highlight-publications.controller';
import { HighlightYoutubeAccountsController } from './controllers/highlight-youtube-accounts.controller';
import { HighlightYoutubeAppController } from './controllers/highlight-youtube-app.controller';
import { HighlightProcessingManager } from './managers/highlight-processing.manager';
import { HighlightUploadSessionManager } from './managers/highlight-upload-session.manager';
import { HighlightUploadManager } from './managers/highlight-upload.manager';
import { HighlightOauthStateRepository } from './repositories/highlight-oauth-state.repository';
import { HighlightPublicationRepository } from './repositories/highlight-publication.repository';
import { HighlightPublishSourceRepository } from './repositories/highlight-publish-source.repository';
import { HighlightScheduleRepository } from './repositories/highlight-schedule.repository';
import { HighlightUploadQueueRepository } from './repositories/highlight-upload-queue.repository';
import { HighlightVideoDataRepository } from './repositories/highlight-video-data.repository';
import { HighlightYoutubeAccountRepository } from './repositories/highlight-youtube-account.repository';
import { HighlightYoutubeAppRepository } from './repositories/highlight-youtube-app.repository';
import { HighlightYoutubeQuotaRepository } from './repositories/highlight-youtube-quota.repository';
import { HighlightOwnVideosService } from './services/highlight-own-videos.service';
import { HighlightPublicationAdmissionService } from './services/highlight-publication-admission.service';
import { HighlightPublicationAutoService } from './services/highlight-publication-auto.service';
import { HighlightPublicationControlService } from './services/highlight-publication-control.service';
import { HighlightPublicationCreateService } from './services/highlight-publication-create.service';
import { HighlightPublicationEventService } from './services/highlight-publication-event.service';
import { HighlightPublicationPortService } from './services/highlight-publication-port.service';
import { HighlightPublicationScheduleService } from './services/highlight-publication-schedule.service';
import { HighlightSourceOwnershipService } from './services/highlight-source-ownership.service';
import { HighlightPublicationStopService } from './services/highlight-publication-stop.service';
import { HighlightUploadCheckService } from './services/highlight-upload-check.service';
import { HighlightUploadExpiryService } from './services/highlight-upload-expiry.service';
import { HighlightUploadOutcomeService } from './services/highlight-upload-outcome.service';
import { HighlightUploaderService } from './services/highlight-uploader.service';
import { HighlightYoutubeAccountService } from './services/highlight-youtube-account.service';
import { HighlightYoutubeAppService } from './services/highlight-youtube-app.service';
import { HighlightYoutubeConnectService } from './services/highlight-youtube-connect.service';
import { HighlightYoutubeGateService } from './services/highlight-youtube-gate.service';
import { HighlightYoutubeReauthService } from './services/highlight-youtube-reauth.service';
import { HighlightYoutubeRevocationService } from './services/highlight-youtube-revocation.service';
import { HighlightSecretSealerService } from '../shared/services/highlight-secret-sealer.service';
import { HighlightYoutubeTokenService } from './services/highlight-youtube-token.service';
import { HighlightYoutubeVerificationService } from './services/highlight-youtube-verification.service';
import { HighlightYoutubeVideoDataService } from './services/highlight-youtube-video-data.service';

/**
 * Optional "upload to my YouTube": the admin's Google app, OAuth with PKCE, linked channels,
 * publications, the resumable uploader, the daily quota and revocation. It provides and exports
 * HIGHLIGHT_PUBLICATION_PORT; @Global, so no other module imports it. It needs the policy and
 * rights ports; the clip store and the event bus are optional (without a store nothing uploads).
 *
 * Off by default: publishing needs the feature on, no kill switch, `uploadsEnabled` in the policy,
 * an enabled Google app and ENCRYPTION_KEY. Reading and disconnecting channels and cancelling
 * uploads always work. The uploader loop starts only when currentRoleRunsHighlightPublishing() (api
 * and all): it needs ENCRYPTION_KEY, which the highlight-worker never holds. cancelForJob writes
 * only the database, so the worker may call it.
 *
 * Quota: every videos.insert increments the Pacific day's project row and user row
 * (highlightQuotaDay) in one transaction; deleting a job or a clip never lowers a user's count.
 */
@Global()
@Module({
  controllers: [
    HighlightYoutubeAccountsController,
    HighlightPublicationsController,
    HighlightYoutubeAppController,
  ],
  providers: [
    { provide: HIGHLIGHT_YOUTUBE_ENDPOINTS, useValue: HIGHLIGHT_DEFAULT_GOOGLE_ENDPOINTS },
    { provide: HIGHLIGHT_YOUTUBE_TIMINGS, useValue: HIGHLIGHT_DEFAULT_YOUTUBE_TIMINGS },
    HighlightGoogleHttpClient,
    HighlightGoogleOauthClient,
    HighlightYoutubeApiClient,
    HighlightYoutubeUploadClient,
    HighlightOauthStateRepository,
    HighlightPublicationRepository,
    HighlightPublishSourceRepository,
    HighlightScheduleRepository,
    HighlightUploadQueueRepository,
    HighlightVideoDataRepository,
    HighlightYoutubeAccountRepository,
    HighlightYoutubeAppRepository,
    HighlightYoutubeQuotaRepository,
    HighlightAccessService,
    HighlightSecretSealerService,
    HighlightYoutubeAppService,
    HighlightYoutubeGateService,
    HighlightYoutubeReauthService,
    HighlightYoutubeTokenService,
    HighlightYoutubeRevocationService,
    HighlightYoutubeAccountService,
    HighlightYoutubeConnectService,
    HighlightOwnVideosService,
    HighlightYoutubeVerificationService,
    HighlightYoutubeVideoDataService,
    HighlightPublicationEventService,
    HighlightSourceOwnershipService,
    HighlightPublicationAdmissionService,
    HighlightPublicationCreateService,
    HighlightPublicationScheduleService,
    HighlightPublicationControlService,
    HighlightPublicationStopService,
    HighlightPublicationAutoService,
    HighlightPublicationPortService,
    HighlightUploadOutcomeService,
    HighlightUploadCheckService,
    HighlightUploadExpiryService,
    HighlightUploadSessionManager,
    HighlightUploadManager,
    HighlightProcessingManager,
    HighlightUploaderService,
    { provide: HIGHLIGHT_PUBLICATION_PORT, useExisting: HighlightPublicationPortService },
  ],
  // The last two are TikTok's check that a YouTube-link source is the user's own video.
  exports: [
    HIGHLIGHT_PUBLICATION_PORT,
    HighlightSourceOwnershipService,
    HighlightYoutubeAccountRepository,
  ],
})
export class HighlightYoutubeModule {}
