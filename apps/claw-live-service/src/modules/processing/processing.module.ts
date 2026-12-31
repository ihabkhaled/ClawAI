import { Module } from '@nestjs/common';

import { BillingModule } from '../billing/billing.module';
import { FileScanModule } from '../file-scan/file-scan.module';
import { HighlightModelRateClient } from '../highlights/billing/clients/highlight-model-rate.client';
import { SourcesModule } from '../sources/sources.module';
import { LiveModelClient } from './adapters/live-model.adapter';
import { LiveResearchClient } from './adapters/research.adapter';
import { TranscriptionAdapter } from './adapters/transcription.adapter';
import { RunLifecycleManager } from './managers/run-lifecycle.manager';
import { ContextBriefManager } from './managers/context-brief.manager';
import { ReportManager } from './managers/report.manager';
import { SummaryManager } from './managers/summary.manager';
import { LiveCouncilService } from './services/live-council.service';
import { TranscriptManager } from './managers/transcript.manager';
import { TranslationManager } from './managers/translation.manager';
import { VisionManager } from './managers/vision.manager';
import { ProcessingRunRepository } from './repositories/processing-run.repository';
import { FencedRunWriter } from './services/fenced-run-writer.service';
import { RunCoordinatorService } from './services/run-coordinator.service';
import { RunEventEmitter } from './services/run-event-emitter.service';
import { RunReconcilerService } from './services/run-reconciler.service';
import { RunWorkerFactory } from './services/run-worker-factory.service';

/**
 * The shared processing pipeline (sections 2–4): run coordination, the lease reconciler
 * and the per-run workers. Needs LIVE_EVENT_PUBLISHER from the realtime module and the
 * global PrismaService, LivePolicyService and RabbitMQService.
 */
@Module({
  imports: [SourcesModule, FileScanModule, BillingModule],
  providers: [
    ProcessingRunRepository,
    FencedRunWriter,
    RunEventEmitter,
    RunCoordinatorService,
    RunReconcilerService,
    RunWorkerFactory,
    RunLifecycleManager,
    TranscriptManager,
    SummaryManager,
    ReportManager,
    ContextBriefManager,
    LiveCouncilService,
    TranslationManager,
    VisionManager,
    LiveModelClient,
    // Prices Live's platform model calls (the same routing-service rates Highlight uses).
    HighlightModelRateClient,
    TranscriptionAdapter,
    LiveResearchClient,
  ],
  exports: [RunCoordinatorService],
})
export class ProcessingModule {}
