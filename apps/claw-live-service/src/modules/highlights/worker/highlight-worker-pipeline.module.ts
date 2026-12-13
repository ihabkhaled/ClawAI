import { Global, Module } from '@nestjs/common';

import { AppConfig } from '../../../app/config/app.config';
import { EGRESS_UPSTREAM } from '../../sources/constants/egress.constants';
import { EgressProxyService } from '../../sources/services/egress-proxy.service';
import { ShareLinkService } from '../../sources/services/share-link.service';
import { SourceUrlGuardService } from '../../sources/services/source-url-guard.service';
import { parseEgressUpstream } from '../../sources/utilities/egress-upstream.utility';
import { HighlightAlignerProcessAdapter } from '../analysis/adapters/highlight-aligner-process.adapter';
import { HighlightAnalysisFilesAdapter } from '../analysis/adapters/highlight-analysis-files.adapter';
import { HighlightTranscriptionClient } from '../analysis/clients/highlight-transcription.client';
import { HighlightAssetManager } from '../analysis/managers/highlight-asset.manager';
import { HighlightClipSpeechManager } from '../analysis/managers/highlight-clip-speech.manager';
import { HighlightObserveManager } from '../analysis/managers/highlight-observe.manager';
import { HighlightSheetViewerManager } from '../analysis/managers/highlight-sheet-viewer.manager';
import { HighlightTranscribeManager } from '../analysis/managers/highlight-transcribe.manager';
import { HighlightWordTimingManager } from '../analysis/managers/highlight-word-timing.manager';
import { HighlightAnalysisRepository } from '../analysis/repositories/highlight-analysis.repository';
import { HighlightAnalysisPortsService } from '../analysis/services/highlight-analysis-ports.service';
import { HighlightObserveStageService } from '../analysis/services/highlight-observe-stage.service';
import { HighlightTranscribeStageService } from '../analysis/services/highlight-transcribe-stage.service';
import { HighlightWordAlignerService } from '../analysis/services/highlight-word-aligner.service';
import { HIGHLIGHT_DATA_ROOT } from '../contracts/constants/highlight-storage.constants';
import {
  HIGHLIGHT_CHARGE_PORT,
  HIGHLIGHT_CLIP_STORE_PORT,
  HIGHLIGHT_DELETION_PORT,
  HIGHLIGHT_EVENT_PORT,
  HIGHLIGHT_MEDIA_TOOL_PORT,
  HIGHLIGHT_MEDIA_WORKSPACE_PORT,
  HIGHLIGHT_MODEL_GATEWAY_PORT,
  HIGHLIGHT_RESEARCH_PORT,
  HIGHLIGHT_SOURCE_LINK_PORT,
  HIGHLIGHT_SOURCE_PROBE_PORT,
} from '../contracts/constants/highlight-tokens.constants';
import { HighlightClipVolumeAdapter } from '../delivery/adapters/highlight-clip-volume.adapter';
import { HIGHLIGHT_CLIP_STORE_ROOT } from '../delivery/constants/highlight-delivery.constants';
import { HighlightFinalizeRepository } from '../jobs/repositories/highlight-finalize.repository';
import { HighlightFinalizeStageService } from '../jobs/services/highlight-finalize-stage.service';
import { HighlightFetchFileAdapter } from '../media/adapters/highlight-fetch-file.adapter';
import { HighlightMediaFilesAdapter } from '../media/adapters/highlight-media-files.adapter';
import { HIGHLIGHT_MEDIA_ROOT } from '../media/constants/highlight-media.constants';
import { HighlightDownloadWatchdogManager } from '../media/managers/highlight-download-watchdog.manager';
import { HighlightDownloadManager } from '../media/managers/highlight-download.manager';
import { HighlightFetchDownloadManager } from '../media/managers/highlight-fetch-download.manager';
import { HighlightProbeRunnerManager } from '../media/managers/highlight-probe-runner.manager';
import { HighlightSheetManager } from '../media/managers/highlight-sheet.manager';
import { HighlightMediaRepository } from '../media/repositories/highlight-media.repository';
import { HighlightAcquireStageService } from '../media/services/highlight-acquire-stage.service';
import { HighlightFfmpegRunnerService } from '../media/services/highlight-ffmpeg-runner.service';
import { HighlightMediaToolService } from '../media/services/highlight-media-tool.service';
import { HighlightMediaWorkspaceService } from '../media/services/highlight-media-workspace.service';
import { HighlightPreflightStageService } from '../media/services/highlight-preflight-stage.service';
import { HighlightScanStageService } from '../media/services/highlight-scan-stage.service';
import { HighlightSourceProbeService } from '../media/services/highlight-source-probe.service';
import { HighlightUploadSourceService } from '../media/services/highlight-upload-source.service';
import { HighlightResearchManager } from '../research/managers/highlight-research.manager';
import { HighlightResearchRepository } from '../research/repositories/highlight-research.repository';
import { HighlightResearchStageService } from '../research/services/highlight-research-stage.service';
import { HIGHLIGHT_CLIP_SPEECH_PORT } from '../render/constants/highlight-render-tokens.constants';
import { HighlightVolumeAdapter } from '../retention/adapters/highlight-volume.adapter';
import {
  HIGHLIGHT_SWEEP_LOCK,
  HIGHLIGHT_VOLUME_ROOT,
} from '../retention/constants/highlight-retention.constants';
import { HighlightPurgeRepository } from '../retention/repositories/highlight-purge.repository';
import { HighlightSweepRepository } from '../retention/repositories/highlight-sweep.repository';
import { HighlightDirectorySweepService } from '../retention/services/highlight-directory-sweep.service';
import { HighlightJobPurgeService } from '../retention/services/highlight-job-purge.service';
import { HighlightLocalSweepLockService } from '../retention/services/highlight-local-sweep-lock.service';
import { HighlightSweepRunnerService } from '../retention/services/highlight-sweep-runner.service';
import { HighlightWorkSweeperService } from '../retention/services/highlight-work-sweeper.service';
import { HighlightGatewayTransportClient } from './clients/highlight-gateway-transport.client';
import { HighlightGatewayClient } from './clients/highlight-gateway.client';
import { HighlightRemoteTranscriptionClient } from './clients/highlight-remote-transcription.client';
import { HighlightRemoteChargeService } from './services/highlight-remote-charge.service';
import { HighlightRemoteEventService } from './services/highlight-remote-event.service';
import { HighlightRemoteModelGatewayService } from './services/highlight-remote-model-gateway.service';
import { HighlightRemoteResearchService } from './services/highlight-remote-research.service';
import { HighlightRemoteSourceLinkService } from './services/highlight-remote-source-link.service';
import { HighlightWorkerLeaseService } from './services/highlight-worker-lease.service';

/**
 * Everything the highlight worker runs beside the engine, policy, selection, copy and render
 * modules (ADR-237). It is the worker's own list, not the API's modules, so the worker never even
 * constructs a class that holds a key, a Redis or RabbitMQ client, a billing or provider client, or a
 * route. Whatever needs one of those is an adapter over the gateway: charge, models, research,
 * speech and job events.
 *
 * A stage provider added to one of the API's modules has to be added here too;
 * `__tests__/highlight-worker-graph.spec.ts` boots this graph and fails while a stage is missing.
 */
@Global()
@Module({
  providers: [
    // The gateway and the adapters over it.
    HighlightGatewayTransportClient,
    HighlightGatewayClient,
    HighlightWorkerLeaseService,
    HighlightRemoteChargeService,
    { provide: HIGHLIGHT_CHARGE_PORT, useExisting: HighlightRemoteChargeService },
    HighlightRemoteModelGatewayService,
    { provide: HIGHLIGHT_MODEL_GATEWAY_PORT, useExisting: HighlightRemoteModelGatewayService },
    HighlightRemoteResearchService,
    { provide: HIGHLIGHT_RESEARCH_PORT, useExisting: HighlightRemoteResearchService },
    // The paid fetch for a refused YouTube link (ADR-302): the key stays in the API role, the worker only asks.
    HighlightRemoteSourceLinkService,
    { provide: HIGHLIGHT_SOURCE_LINK_PORT, useExisting: HighlightRemoteSourceLinkService },
    HighlightRemoteEventService,
    { provide: HIGHLIGHT_EVENT_PORT, useExisting: HighlightRemoteEventService },
    // Media: the tools that touch hostile input, behind the egress guard. No route of its own: the
    // guard and the share-link follow both go through the highlight-egress container.
    {
      provide: EGRESS_UPSTREAM,
      useFactory: () => parseEgressUpstream(AppConfig.get().HIGHLIGHT_EGRESS_URL ?? ''),
    },
    SourceUrlGuardService,
    ShareLinkService,
    EgressProxyService,
    { provide: HIGHLIGHT_MEDIA_ROOT, useValue: HIGHLIGHT_DATA_ROOT },
    HighlightMediaFilesAdapter,
    HighlightMediaRepository,
    HighlightDownloadWatchdogManager,
    HighlightDownloadManager,
    HighlightFetchFileAdapter,
    HighlightFetchDownloadManager,
    HighlightProbeRunnerManager,
    HighlightSheetManager,
    HighlightFfmpegRunnerService,
    HighlightMediaToolService,
    HighlightMediaWorkspaceService,
    HighlightSourceProbeService,
    HighlightUploadSourceService,
    HighlightPreflightStageService,
    HighlightAcquireStageService,
    HighlightScanStageService,
    { provide: HIGHLIGHT_SOURCE_PROBE_PORT, useExisting: HighlightSourceProbeService },
    { provide: HIGHLIGHT_MEDIA_WORKSPACE_PORT, useExisting: HighlightMediaWorkspaceService },
    { provide: HIGHLIGHT_MEDIA_TOOL_PORT, useExisting: HighlightMediaToolService },
    // Transcribe, observe and research.
    HighlightAnalysisFilesAdapter,
    { provide: HighlightTranscriptionClient, useClass: HighlightRemoteTranscriptionClient },
    HighlightAnalysisRepository,
    HighlightAnalysisPortsService,
    HighlightAssetManager,
    HighlightAlignerProcessAdapter,
    HighlightWordAlignerService,
    HighlightWordTimingManager,
    HighlightTranscribeManager,
    // The clip heard again for its captions: it cuts here, and the API role picks the model.
    HighlightClipSpeechManager,
    { provide: HIGHLIGHT_CLIP_SPEECH_PORT, useExisting: HighlightClipSpeechManager },
    HighlightSheetViewerManager,
    HighlightObserveManager,
    HighlightTranscribeStageService,
    HighlightObserveStageService,
    HighlightResearchRepository,
    HighlightResearchManager,
    HighlightResearchStageService,
    // Finalize, and the clip volume the render stage writes.
    HighlightFinalizeRepository,
    HighlightFinalizeStageService,
    { provide: HIGHLIGHT_CLIP_STORE_ROOT, useValue: HIGHLIGHT_DATA_ROOT },
    HighlightClipVolumeAdapter,
    { provide: HIGHLIGHT_CLIP_STORE_PORT, useExisting: HighlightClipVolumeAdapter },
    // Deleting a job and sweeping the work volume. The lock is in process: one worker, one volume.
    { provide: HIGHLIGHT_VOLUME_ROOT, useValue: HIGHLIGHT_DATA_ROOT },
    HighlightVolumeAdapter,
    HighlightPurgeRepository,
    HighlightSweepRepository,
    HighlightDirectorySweepService,
    HighlightJobPurgeService,
    HighlightLocalSweepLockService,
    { provide: HIGHLIGHT_SWEEP_LOCK, useExisting: HighlightLocalSweepLockService },
    HighlightSweepRunnerService,
    HighlightWorkSweeperService,
    { provide: HIGHLIGHT_DELETION_PORT, useExisting: HighlightJobPurgeService },
  ],
  exports: [
    HIGHLIGHT_CHARGE_PORT,
    HIGHLIGHT_MODEL_GATEWAY_PORT,
    HIGHLIGHT_RESEARCH_PORT,
    HIGHLIGHT_EVENT_PORT,
    HIGHLIGHT_SOURCE_PROBE_PORT,
    HIGHLIGHT_MEDIA_WORKSPACE_PORT,
    HIGHLIGHT_MEDIA_TOOL_PORT,
    HIGHLIGHT_CLIP_STORE_PORT,
    HIGHLIGHT_DELETION_PORT,
    HIGHLIGHT_CLIP_SPEECH_PORT,
    HighlightGatewayClient,
  ],
})
export class HighlightWorkerPipelineModule {}
