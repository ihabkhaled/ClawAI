import { Module } from '@nestjs/common';
import { FileTunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { FilesController } from './controllers/files.controller';
import { FilesInternalController } from './controllers/files-internal.controller';
import { FilesGeneratedVideoStreamController } from './controllers/files-generated-video-stream.controller';
import { FilesScanStreamController } from './controllers/files-scan-stream.controller';
import { GeneratedVideoStreamService } from './services/generated-video-stream.service';
import { ScanStreamService } from './services/scan-stream.service';
import { FileArchiveController } from './controllers/file-archive.controller';
import { FilesArchiveInternalController } from './controllers/files-archive-internal.controller';
import { FilesLinkInternalController } from './controllers/files-link-internal.controller';
import { FilesWebPictureInternalController } from './controllers/files-web-picture-internal.controller';
import { LinkFileService } from './services/link-file.service';
import { WebPictureService } from './services/web-picture.service';
import { ArchiveRepackManager } from './managers/archive-repack.manager';
import { ArchiveOperationService } from './services/archive-operation.service';
import { FilesService } from './services/files.service';
import { ArchiveEntriesService } from './services/archive-entries.service';
import { FilesRepository } from './repositories/files.repository';
import { FileChunksRepository } from './repositories/file-chunks.repository';
import { FileProcessingManager } from './managers/file-processing.manager';
import { FileSecurityManager } from './managers/file-security.manager';
import { ChunkedUploadManager } from './managers/chunked-upload.manager';
import { FileRemovalManager } from './managers/file-removal.manager';
import { FileSlotManager } from './managers/file-slot.manager';
import { FileReplayRepository } from './repositories/file-replay.repository';
import { FileRetentionSweeperManager } from './managers/file-retention-sweeper.manager';
import { ZipExpansionManager } from './managers/zip-expansion.manager';
import { ArchiveRecoveryManager } from './managers/archive-recovery.manager';
import { TranscriptionManager } from './managers/transcription.manager';
import { TranscriptionMeterManager } from './managers/transcription-meter.manager';
import { TranscriptionTrialGateManager } from './managers/transcription-trial-gate.manager';
import { TranscriptionCapabilityClient } from './clients/transcription-capability.client';
import { VideoProcessingManager } from './managers/video-processing.manager';
import { VideoMediaManager } from './managers/video-media.manager';
import { VideoPlanLimitManager } from './managers/video-plan-limit.manager';
import { VideoFramesService } from './services/video-frames.service';
import { VideoCancellationManager } from './managers/video-cancellation.manager';
import { VideoStaleRecoveryManager } from './managers/video-stale-recovery.manager';
import { VideoCancellationService } from './services/video-cancellation.service';
import { TranscriptionReadManager } from './managers/transcription-read.manager';
import { TranscriptionReadService } from './services/transcription-read.service';
import { TranscriptionChunkManager } from './managers/transcription-chunk.manager';
import { TranscriptionChunkService } from './services/transcription-chunk.service';
import { TranscriptionMediaManager } from './managers/transcription-media.manager';
import { TranscriptionMediaService } from './services/transcription-media.service';
import { FilesMediaInternalController } from './controllers/files-media-internal.controller';
import { TranscriptionRateClient } from './clients/transcription-rate.client';
import { TranscriptionCostManager } from './managers/transcription-cost.manager';
import { TranscriptionPlatformCostRepository } from './repositories/transcription-platform-cost.repository';
import { TranscriptionCostsAdminController } from './controllers/transcription-costs-admin.controller';
import { TranscriptionCostReportService } from './services/transcription-cost-report.service';

@Module({
  imports: [FileTunableSettingsModule],
  controllers: [
    // Before FilesController, so none of its `:id` routes can shadow the admin path.
    TranscriptionCostsAdminController,
    FilesController,
    FileArchiveController,
    FilesInternalController,
    FilesArchiveInternalController,
    // ADR-315: the real bytes behind a link or an owned file, in the asked format.
    FilesLinkInternalController,
    // ADR-359: a picture from a cited web page, read as a small scanned copy and kept for its user.
    FilesWebPictureInternalController,
    FilesScanStreamController,
    // A clip image-service generated, streamed in raw and scanned before it is stored (rule 73).
    FilesGeneratedVideoStreamController,
    FilesMediaInternalController,
  ],
  providers: [
    FilesService,
    // ADR-262 addendum: the stream scan other services call for a recording over 15 MB.
    ScanStreamService,
    GeneratedVideoStreamService,
    ArchiveEntriesService,
    // ADR-312: what chat asks of an archive (open, extract, re-pack).
    ArchiveOperationService,
    ArchiveRepackManager,
    LinkFileService,
    WebPictureService,
    // The daily slot of a file made from the user's own files; file-transform uses it too.
    FileSlotManager,
    FileReplayRepository,
    FilesRepository,
    FileChunksRepository,
    FileProcessingManager,
    FileSecurityManager,
    ChunkedUploadManager,
    // The one way a file is removed, descendants included.
    FileRemovalManager,
    FileRetentionSweeperManager,
    ZipExpansionManager,
    // Takes up, at boot, the archives a restart left waiting.
    ArchiveRecoveryManager,
    // B6b - audio transcription. The manager subscribes to
    // file.transcribe_requested in onModuleInit, which is what asserts the
    // queue before FileProcessingManager can publish into it.
    TranscriptionManager,
    // Multimodal batch 4 - PAYG metering per transcription attempt. PaygMeter
    // comes from the @Global() EntitlementsModule in AppModule.
    TranscriptionMeterManager,
    TranscriptionTrialGateManager,
    TranscriptionCapabilityClient,
    // Multimodal batch 7 - video processing (ffprobe/ffmpeg). The manager
    // subscribes to file.video_process_requested in onModuleInit, which
    // asserts the queue before FileProcessingManager can publish into it.
    VideoProcessingManager,
    VideoMediaManager,
    VideoPlanLimitManager,
    VideoFramesService,
    // Pack section 72 - user cancellation of a processing video (Redis flag,
    // replica-safe; see VideoCancellationManager).
    VideoCancellationManager,
    // Re-queues video jobs lost to a restart (boot + every 60 s).
    VideoStaleRecoveryManager,
    VideoCancellationService,
    // Stateless BILLED audio/video read (POST /files/transcribe-text).
    TranscriptionReadManager,
    TranscriptionReadService,
    TranscriptionChunkManager,
    TranscriptionChunkService,
    // ADR-251 - a recording a user linked in research, platform-paid.
    TranscriptionMediaManager,
    TranscriptionMediaService,
    TranscriptionRateClient,
    // What the platform pays for a call no user is charged for.
    TranscriptionCostManager,
    TranscriptionPlatformCostRepository,
    TranscriptionCostReportService,
  ],
  exports: [
    FilesService,
    FilesRepository,
    FileChunksRepository,
    FileSecurityManager,
    FileSlotManager,
    // Account deletion (ADR-266) removes files and half-finished uploads through these.
    FileRemovalManager,
    ChunkedUploadManager,
  ],
})
export class FilesModule {}
