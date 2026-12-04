import { Global, Module } from '@nestjs/common';

import { HIGHLIGHT_DATA_ROOT } from '../contracts/constants/highlight-storage.constants';
import { HIGHLIGHT_UPLOAD_PORT } from '../contracts/constants/highlight-tokens.constants';
import { HIGHLIGHT_MEDIA_ROOT } from '../media/constants/highlight-media.constants';
import { HighlightAccessService } from '../shared/services/highlight-access.service';
import { HighlightKeyedQueueService } from '../shared/services/highlight-keyed-queue.service';
import { HighlightUploadFilesAdapter } from './adapters/highlight-upload-files.adapter';
import { HighlightUploadController } from './controllers/highlight-upload.controller';
import { HighlightUploadRepository } from './repositories/highlight-upload.repository';
import { HighlightUploadKeepService } from './services/highlight-upload-keep.service';
import { HighlightUploadPortService } from './services/highlight-upload-port.service';
import { HighlightUploadRouteService } from './services/highlight-upload-route.service';
import { HighlightUploadSweeperService } from './services/highlight-upload-sweeper.service';
import { HighlightUploadTokenService } from './services/highlight-upload-token.service';

/**
 * A video file the user uploads as the source of a Highlight job (ADR-254): the routes under
 * `/highlights/uploads`, the signed source token and the sweeper. API role only (`api` and `all`): the
 * worker never loads it. The check of the finished file (virus scan, magic bytes, ffprobe) is NOT here:
 * it runs in the isolated worker (`upload-check/`, ADR-259), and this module never runs a tool on the
 * bytes. It provides and exports HIGHLIGHT_UPLOAD_PORT (jobs ask whether a file is usable; retention
 * removes files with a job or an account); @Global, so no other module imports it.
 */
@Global()
@Module({
  controllers: [HighlightUploadController],
  providers: [
    { provide: HIGHLIGHT_MEDIA_ROOT, useValue: HIGHLIGHT_DATA_ROOT },
    HighlightAccessService,
    HighlightKeyedQueueService,
    HighlightUploadFilesAdapter,
    HighlightUploadRepository,
    HighlightUploadTokenService,
    HighlightUploadKeepService,
    HighlightUploadRouteService,
    HighlightUploadPortService,
    HighlightUploadSweeperService,
    { provide: HIGHLIGHT_UPLOAD_PORT, useExisting: HighlightUploadPortService },
  ],
  exports: [HIGHLIGHT_UPLOAD_PORT],
})
export class HighlightUploadModule {}
