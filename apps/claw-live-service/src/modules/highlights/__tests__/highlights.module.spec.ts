import 'reflect-metadata';
import { describe, expect, it } from 'vitest';

import { HighlightAdminModule } from '../admin/highlight-admin.module';
import { HighlightAnalysisModule } from '../analysis/highlight-analysis.module';
import { HighlightBillingModule } from '../billing/highlight-billing.module';
import { HighlightCostRecordModule } from '../billing/highlight-cost-record.module';
import { HighlightCopyModule } from '../copy/highlight-copy.module';
import { HighlightDeliveryModule } from '../delivery/highlight-delivery.module';
import { HighlightEngineModule } from '../engine/highlight-engine.module';
import { HighlightsModule } from '../highlights.module';
import { HighlightJobsModule } from '../jobs/highlight-jobs.module';
import { HighlightMediaModule } from '../media/highlight-media.module';
import { HighlightModelsModule } from '../models/highlight-models.module';
import { HighlightPlansModule } from '../policy/highlight-plans.module';
import { HighlightPolicyModule } from '../policy/highlight-policy.module';
import { HighlightRealtimeModule } from '../realtime/highlight-realtime.module';
import { HighlightRenderModule } from '../render/highlight-render.module';
import { HighlightResearchModule } from '../research/highlight-research.module';
import { HighlightRetentionModule } from '../retention/highlight-retention.module';
import { HighlightSelectionModule } from '../selection/highlight-selection.module';
import { HighlightSourceFetchModule } from '../source-fetch/highlight-source-fetch.module';
import { HighlightTiktokModule } from '../tiktok/highlight-tiktok.module';
import { HighlightTokensModule } from '../tokens/highlight-tokens.module';
import { HighlightUploadCheckModule } from '../upload-check/highlight-upload-check.module';
import { HighlightUploadModule } from '../upload/highlight-upload.module';
import { HighlightYoutubeModule } from '../youtube/highlight-youtube.module';

const SUB_MODULES = [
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
];

describe('HighlightsModule', () => {
  it('imports exactly the listed sub-modules and nothing else', () => {
    const imports = Reflect.getMetadata('imports', HighlightsModule) as unknown[];
    expect(imports).toHaveLength(SUB_MODULES.length);
    expect(imports).toEqual(expect.arrayContaining(SUB_MODULES));
  });

  it('makes every sub-module global, so a port needs no import between modules', () => {
    // The cost-record sweep provides no port.
    for (const module of SUB_MODULES.filter((entry) => entry !== HighlightCostRecordModule)) {
      expect(Reflect.getMetadata('__module:global__', module)).toBe(true);
    }
  });
});
