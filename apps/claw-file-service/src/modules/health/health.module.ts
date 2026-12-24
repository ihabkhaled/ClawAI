import { Module } from '@nestjs/common';

import { FileTunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { ConvertWorkerHealthClient } from './clients/convert-worker-health.client';
import { HealthController } from './controllers/health.controller';
import { HealthService } from './services/health.service';

@Module({
  imports: [FileTunableSettingsModule],
  controllers: [HealthController],
  providers: [HealthService, ConvertWorkerHealthClient],
})
export class HealthModule {}
