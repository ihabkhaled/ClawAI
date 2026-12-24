import { Module } from '@nestjs/common';

import { FileTransformModule } from '../file-transform/file-transform.module';
import { TransformJobManager } from '../file-transform/managers/transform-job.manager';
import { TransformSourceManager } from '../file-transform/managers/transform-source.manager';
import { FilesModule } from '../files/files.module';
import { FileTunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { ComposeInternalController } from './controllers/compose-internal.controller';
import { ComposeSlotsManager } from './managers/compose-slots.manager';
import { ComposeStopsManager } from './managers/compose-stops.manager';
import { ComposeService } from './services/compose.service';

/** Videos made from a storyboard or from clips, by the isolated convert worker. */
@Module({
  imports: [FilesModule, FileTunableSettingsModule, FileTransformModule],
  controllers: [ComposeInternalController],
  providers: [
    ComposeService,
    ComposeSlotsManager,
    ComposeStopsManager,
    TransformJobManager,
    TransformSourceManager,
  ],
})
export class ComposeModule {}
