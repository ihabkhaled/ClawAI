import { Module } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { MediaLinksModule } from '../media-links/media-links.module';
import { SourcesModule } from '../sources/sources.module';
import { LiveTunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { PlatformMediaFileStoreClient } from './clients/platform-media-file-store.client';
import { PLATFORM_MEDIA_SETTINGS_READER } from './constants/platform-media.constants';
import { PlatformMediaInternalController } from './controllers/platform-media-internal.controller';
import { PlatformMediaConvertManager } from './managers/platform-media-convert.manager';
import { PlatformMediaService } from './services/platform-media.service';

/** Platform audio and video hand-back. API role only, like MediaLinksModule, whose download path it uses. */
@Module({
  imports: [SourcesModule, MediaLinksModule, LiveTunableSettingsModule],
  controllers: [PlatformMediaInternalController],
  providers: [
    PlatformMediaService,
    PlatformMediaConvertManager,
    PlatformMediaFileStoreClient,
    { provide: PLATFORM_MEDIA_SETTINGS_READER, useExisting: CachedSettingsReader },
  ],
})
export class PlatformMediaModule {}
