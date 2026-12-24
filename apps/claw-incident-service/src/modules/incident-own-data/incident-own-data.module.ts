import { Module } from '@nestjs/common';

import { IncidentGuardModule } from '../incident-guard/incident-guard.module';
import { IncidentKeysModule } from '../incident-keys/incident-keys.module';
import { IncidentAccountDeletionConsumer } from './consumers/incident-account-deletion.consumer';
import { IncidentOwnDataController } from './controllers/incident-own-data.controller';
import { IncidentOwnDataRepository } from './repositories/incident-own-data.repository';
import { IncidentOwnDataService } from './services/incident-own-data.service';

@Module({
  imports: [IncidentGuardModule, IncidentKeysModule],
  controllers: [IncidentOwnDataController],
  providers: [IncidentOwnDataRepository, IncidentOwnDataService, IncidentAccountDeletionConsumer],
})
export class IncidentOwnDataModule {}
