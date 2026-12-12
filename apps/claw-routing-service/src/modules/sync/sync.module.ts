import { Module } from '@nestjs/common';
import { RouterModelsModule } from '../router-models/router-models.module';
import { TunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { RouterSyncController } from './controllers/router-sync.controller';
import { RouterSyncManager } from './managers/router-sync.manager';
import { RouterSyncService } from './services/router-sync.service';

@Module({
  imports: [RouterModelsModule, TunableSettingsModule],
  controllers: [RouterSyncController],
  providers: [RouterSyncService, RouterSyncManager],
  exports: [RouterSyncService, RouterSyncManager],
})
export class SyncModule {}
