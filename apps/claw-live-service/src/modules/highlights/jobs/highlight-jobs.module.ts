import { Global, Module } from '@nestjs/common';

import {
  HIGHLIGHT_JOB_VIEW_PORT,
  HIGHLIGHT_RIGHTS_PORT,
} from '../contracts/constants/highlight-tokens.constants';
import { HighlightClipsController } from './controllers/highlight-clips.controller';
import { HighlightConfigController } from './controllers/highlight-config.controller';
import { HighlightJobsController } from './controllers/highlight-jobs.controller';
import { HighlightMaybesController } from './controllers/highlight-maybes.controller';
import { HighlightClipEditRepository } from './repositories/highlight-clip-edit.repository';
import { HighlightClipRepository } from './repositories/highlight-clip.repository';
import { HighlightFinalizeRepository } from './repositories/highlight-finalize.repository';
import { HighlightJobContinueRepository } from './repositories/highlight-job-continue.repository';
import { HighlightJobRepository } from './repositories/highlight-job.repository';
import { HighlightMaybeRepository } from './repositories/highlight-maybe.repository';
import { HighlightOutboxRepository } from './repositories/highlight-outbox.repository';
import { HighlightRightsRepository } from './repositories/highlight-rights.repository';
import { HighlightAccessService } from '../shared/services/highlight-access.service';
import { HighlightClipEditService } from './services/highlight-clip-edit.service';
import { HighlightClipService } from './services/highlight-clip.service';
import { HighlightConfigService } from './services/highlight-config.service';
import { HighlightFinalizeStageService } from './services/highlight-finalize-stage.service';
import { HighlightFinishedDeliveryService } from './services/highlight-finished-delivery.service';
import { HighlightFinishedPublisherService } from './services/highlight-finished-publisher.service';
import { HighlightJobContinueService } from './services/highlight-job-continue.service';
import { HighlightJobCreateService } from './services/highlight-job-create.service';
import { HighlightJobLifecycleService } from './services/highlight-job-lifecycle.service';
import { HighlightJobViewService } from './services/highlight-job-view.service';
import { HighlightLiveUpdatesService } from './services/highlight-live-updates.service';
import { HighlightMaybeService } from './services/highlight-maybe.service';
import { HighlightPublishCheckService } from './services/highlight-publish-check.service';
import { HighlightQuoteService } from './services/highlight-quote.service';
import { HighlightRetryDraftService } from './services/highlight-retry-draft.service';
import { HighlightRightsService } from './services/highlight-rights.service';
import { HighlightYoutubeStatusService } from './services/highlight-youtube-status.service';

/**
 * The control routes: config, estimates, create, list, cancel, resume, continue (a failed job goes on in place), rights, delete, clips and maybe clips (list, and a pick that renders one).
 * Provides and exports HIGHLIGHT_JOB_VIEW_PORT and HIGHLIGHT_RIGHTS_PORT; @Global, so no other
 * module imports it. Every port of another package is an optional injection, so a package that has
 * not landed never stops the service from starting: new work is then refused.
 *
 * It owns the FINALIZE stage (HighlightFinalizeStageService, registered in `onModuleInit`) and the
 * finished-event outbox (HighlightFinishedPublisherService, LIVE_ROLE api and all), which sends
 * `highlight.job_finished` and the notification and queues the auto-uploads through
 * PublicationPort.enqueueForJob. `DELETE /clips/:id` stops that clip's uploads through
 * PublicationPort.cancelForClip.
 *
 * The gate (HighlightAccessService, inside each new-work service, not a class decorator): estimates,
 * eligibility, create, resume, rights and clip re-cuts need the feature-access rule; config, reads, clip edits,
 * cancel and delete are open to the owner. `GET /highlights/config` always answers.
 */
@Global()
@Module({
  controllers: [
    HighlightConfigController,
    HighlightJobsController,
    HighlightClipsController,
    HighlightMaybesController,
  ],
  providers: [
    HighlightClipRepository,
    HighlightFinalizeRepository,
    HighlightJobContinueRepository,
    HighlightJobRepository,
    HighlightMaybeRepository,
    HighlightOutboxRepository,
    HighlightRightsRepository,
    HighlightAccessService,
    HighlightClipEditRepository,
    HighlightClipEditService,
    HighlightClipService,
    HighlightConfigService,
    HighlightFinalizeStageService,
    HighlightFinishedDeliveryService,
    HighlightFinishedPublisherService,
    HighlightJobContinueService,
    HighlightJobCreateService,
    HighlightJobLifecycleService,
    HighlightJobViewService,
    HighlightLiveUpdatesService,
    HighlightMaybeService,
    HighlightPublishCheckService,
    HighlightQuoteService,
    HighlightRetryDraftService,
    HighlightRightsService,
    HighlightYoutubeStatusService,
    { provide: HIGHLIGHT_JOB_VIEW_PORT, useExisting: HighlightJobViewService },
    { provide: HIGHLIGHT_RIGHTS_PORT, useExisting: HighlightRightsService },
  ],
  exports: [HIGHLIGHT_JOB_VIEW_PORT, HIGHLIGHT_RIGHTS_PORT],
})
export class HighlightJobsModule {}
