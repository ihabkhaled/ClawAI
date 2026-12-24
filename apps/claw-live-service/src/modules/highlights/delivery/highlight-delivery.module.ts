import { Global, Module } from '@nestjs/common';

import { HIGHLIGHT_DATA_ROOT } from '../contracts/constants/highlight-storage.constants';
import { HIGHLIGHT_CLIP_STORE_PORT } from '../contracts/constants/highlight-tokens.constants';
import { HighlightClipVolumeAdapter } from './adapters/highlight-clip-volume.adapter';
import { HIGHLIGHT_CLIP_STORE_ROOT } from './constants/highlight-delivery.constants';
import { HighlightMediaTokenController } from './controllers/highlight-media-token.controller';
import { HighlightMediaController } from './controllers/highlight-media.controller';
import { HighlightMediaResponseManager } from './managers/highlight-media-response.manager';
import { HighlightMediaRepository } from './repositories/highlight-media.repository';
import { HighlightMediaFileService } from './services/highlight-media-file.service';
import { HighlightMediaTokenService } from './services/highlight-media-token.service';

/**
 * The clip volume and downloads: `POST /highlights/clips/:id/media-tokens` and the public
 * `GET /highlights/media/:token` (signed, 10 minutes, one file, Range, no-store). No feature or
 * plan gate. It provides and exports HIGHLIGHT_CLIP_STORE_PORT; @Global, so no other module imports
 * it.
 */
@Global()
@Module({
  controllers: [HighlightMediaTokenController, HighlightMediaController],
  providers: [
    { provide: HIGHLIGHT_CLIP_STORE_ROOT, useValue: HIGHLIGHT_DATA_ROOT },
    HighlightClipVolumeAdapter,
    { provide: HIGHLIGHT_CLIP_STORE_PORT, useExisting: HighlightClipVolumeAdapter },
    HighlightMediaRepository,
    HighlightMediaTokenService,
    HighlightMediaFileService,
    HighlightMediaResponseManager,
  ],
  exports: [HIGHLIGHT_CLIP_STORE_PORT, HIGHLIGHT_CLIP_STORE_ROOT],
})
export class HighlightDeliveryModule {}
