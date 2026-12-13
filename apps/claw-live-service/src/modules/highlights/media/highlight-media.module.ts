import { Global, Module } from '@nestjs/common';

import { SourcesModule } from '../../sources/sources.module';
import { HIGHLIGHT_DATA_ROOT } from '../contracts/constants/highlight-storage.constants';
import { HighlightAccessService } from '../shared/services/highlight-access.service';
import {
  HIGHLIGHT_MEDIA_TOOL_PORT,
  HIGHLIGHT_MEDIA_WORKSPACE_PORT,
  HIGHLIGHT_SOURCE_PROBE_PORT,
} from '../contracts/constants/highlight-tokens.constants';
import { HighlightFetchFileAdapter } from './adapters/highlight-fetch-file.adapter';
import { HighlightMediaFilesAdapter } from './adapters/highlight-media-files.adapter';
import { HIGHLIGHT_MEDIA_ROOT } from './constants/highlight-media.constants';
import { HighlightSourceProbeController } from './controllers/highlight-source-probe.controller';
import { HighlightDownloadWatchdogManager } from './managers/highlight-download-watchdog.manager';
import { HighlightDownloadManager } from './managers/highlight-download.manager';
import { HighlightFetchDownloadManager } from './managers/highlight-fetch-download.manager';
import { HighlightProbeRunnerManager } from './managers/highlight-probe-runner.manager';
import { HighlightSheetManager } from './managers/highlight-sheet.manager';
import { HighlightMediaRepository } from './repositories/highlight-media.repository';
import { HighlightProbeCacheRepository } from './repositories/highlight-probe-cache.repository';
import { HighlightProbeQuotaRepository } from './repositories/highlight-probe-quota.repository';
import { HighlightAcquireStageService } from './services/highlight-acquire-stage.service';
import { HighlightFfmpegRunnerService } from './services/highlight-ffmpeg-runner.service';
import { HighlightMediaToolService } from './services/highlight-media-tool.service';
import { HighlightMediaWorkspaceService } from './services/highlight-media-workspace.service';
import { HighlightPreflightStageService } from './services/highlight-preflight-stage.service';
import { HighlightProbeRouteService } from './services/highlight-probe-route.service';
import { HighlightScanStageService } from './services/highlight-scan-stage.service';
import { HighlightSourceProbeService } from './services/highlight-source-probe.service';
import { HighlightUploadSourceService } from './services/highlight-upload-source.service';

/**
 * Media: `POST /highlights/sources/probe`, the disk budget and job files, the tools that touch
 * hostile media (yt-dlp behind the egress guard, ffmpeg on local files only) and the PREFLIGHT,
 * ACQUIRE and SCAN stages. Provides and exports HIGHLIGHT_SOURCE_PROBE_PORT,
 * HIGHLIGHT_MEDIA_WORKSPACE_PORT and HIGHLIGHT_MEDIA_TOOL_PORT; @Global, so no other module
 * imports it. It registers its stages with the engine, which runs them only in the worker roles.
 */
@Global()
@Module({
  imports: [SourcesModule],
  controllers: [HighlightSourceProbeController],
  providers: [
    { provide: HIGHLIGHT_MEDIA_ROOT, useValue: HIGHLIGHT_DATA_ROOT },
    HighlightMediaFilesAdapter,
    HighlightMediaRepository,
    HighlightProbeQuotaRepository,
    HighlightProbeCacheRepository,
    HighlightDownloadWatchdogManager,
    HighlightDownloadManager,
    HighlightFetchFileAdapter,
    HighlightFetchDownloadManager,
    HighlightProbeRunnerManager,
    HighlightSheetManager,
    HighlightFfmpegRunnerService,
    HighlightMediaToolService,
    HighlightMediaWorkspaceService,
    HighlightUploadSourceService,
    HighlightSourceProbeService,
    HighlightAccessService,
    HighlightProbeRouteService,
    HighlightPreflightStageService,
    HighlightAcquireStageService,
    HighlightScanStageService,
    { provide: HIGHLIGHT_SOURCE_PROBE_PORT, useExisting: HighlightSourceProbeService },
    { provide: HIGHLIGHT_MEDIA_WORKSPACE_PORT, useExisting: HighlightMediaWorkspaceService },
    { provide: HIGHLIGHT_MEDIA_TOOL_PORT, useExisting: HighlightMediaToolService },
  ],
  exports: [HIGHLIGHT_SOURCE_PROBE_PORT, HIGHLIGHT_MEDIA_WORKSPACE_PORT, HIGHLIGHT_MEDIA_TOOL_PORT],
})
export class HighlightMediaModule {}
