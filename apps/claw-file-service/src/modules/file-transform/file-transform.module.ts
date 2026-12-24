import { Module } from '@nestjs/common';

import { FilesModule } from '../files/files.module';
import { FileTunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { FileTransformInternalController } from './controllers/file-transform-internal.controller';
import { TransformAllowanceManager } from './managers/transform-allowance.manager';
import { TransformJobManager } from './managers/transform-job.manager';
import { TransformSlotsManager } from './managers/transform-slots.manager';
import { TransformSourceManager } from './managers/transform-source.manager';
import { FileTransformService } from './services/file-transform.service';

/** Conversions and edits of the user's own files, done by the isolated convert worker. */
@Module({
  imports: [FilesModule, FileTunableSettingsModule],
  controllers: [FileTransformInternalController],
  providers: [
    FileTransformService,
    TransformAllowanceManager,
    TransformJobManager,
    TransformSlotsManager,
    TransformSourceManager,
  ],
  // Compose yields to short conversions by reading how many are running or waiting.
  exports: [TransformSlotsManager],
})
export class FileTransformModule {}
