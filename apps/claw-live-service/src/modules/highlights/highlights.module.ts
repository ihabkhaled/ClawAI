import { Module } from '@nestjs/common';

import { HighlightAdminModule } from './admin/highlight-admin.module';
import { HighlightAnalysisModule } from './analysis/highlight-analysis.module';
import { HighlightBillingModule } from './billing/highlight-billing.module';
import { HighlightCostRecordModule } from './billing/highlight-cost-record.module';
import { HighlightCopyModule } from './copy/highlight-copy.module';
import { HighlightDeliveryModule } from './delivery/highlight-delivery.module';
import { HighlightEngineModule } from './engine/highlight-engine.module';
import { HighlightJobsModule } from './jobs/highlight-jobs.module';
import { HighlightMediaModule } from './media/highlight-media.module';
import { HighlightModelsModule } from './models/highlight-models.module';
import { HighlightPlansModule } from './policy/highlight-plans.module';
import { HighlightPolicyModule } from './policy/highlight-policy.module';
import { HighlightRealtimeModule } from './realtime/highlight-realtime.module';
import { HighlightRenderModule } from './render/highlight-render.module';
import { HighlightResearchModule } from './research/highlight-research.module';
import { HighlightRetentionModule } from './retention/highlight-retention.module';
import { HighlightSelectionModule } from './selection/highlight-selection.module';
import { HighlightSourceFetchModule } from './source-fetch/highlight-source-fetch.module';
import { HighlightTiktokModule } from './tiktok/highlight-tiktok.module';
import { HighlightTokensModule } from './tokens/highlight-tokens.module';
import { HighlightUploadCheckModule } from './upload-check/highlight-upload-check.module';
import { HighlightUploadModule } from './upload/highlight-upload.module';
import { HighlightYoutubeModule } from './youtube/highlight-youtube.module';

/**
 * Highlight Studio: a long recorded video becomes highlight clips with a title, description and tags,
 * ready to download and, where it applies, to upload to the user's YouTube or post to TikTok. Routes
 * `/api/v1/highlights/**`; tables `highlight_*` in `claw_live`.
 *
 * Sub-modules see only `contracts/` and the ports each provides (all @Global). `LIVE_ROLE` decides
 * which process runs the engine (WP2).
 */
@Module({
  imports: [
    HighlightEngineModule,
    HighlightRealtimeModule,
    HighlightJobsModule,
    HighlightPolicyModule,
    HighlightPlansModule,
    HighlightAdminModule,
    HighlightRetentionModule,
    HighlightBillingModule,
    HighlightCostRecordModule,
    HighlightModelsModule,
    HighlightTokensModule,
    HighlightMediaModule,
    HighlightUploadModule,
    HighlightUploadCheckModule,
    HighlightAnalysisModule,
    HighlightResearchModule,
    HighlightSelectionModule,
    HighlightCopyModule,
    HighlightRenderModule,
    HighlightDeliveryModule,
    HighlightYoutubeModule,
    HighlightTiktokModule,
    HighlightSourceFetchModule,
  ],
})
export class HighlightsModule {}
