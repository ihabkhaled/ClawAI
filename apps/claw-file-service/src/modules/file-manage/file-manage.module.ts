import { Module } from '@nestjs/common';
import { FilesModule } from '../files/files.module';
import { FileTunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { FileManageInternalController } from './controllers/file-manage-internal.controller';
import { FileManageRepository } from './repositories/file-manage.repository';
import { PendingFileDeleteRepository } from './repositories/pending-file-delete.repository';
import { FileManageService } from './services/file-manage.service';

/** Search and delete of the user's own files, asked from chat. */
@Module({
  imports: [FilesModule, FileTunableSettingsModule],
  controllers: [FileManageInternalController],
  providers: [FileManageService, FileManageRepository, PendingFileDeleteRepository],
})
export class FileManageModule {}
