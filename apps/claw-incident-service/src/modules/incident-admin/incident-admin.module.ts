import { Module } from '@nestjs/common';

import { IncidentFixesModule } from '../incident-fixes/incident-fixes.module';
import { IncidentGroupingModule } from '../incident-grouping/incident-grouping.module';
import { IncidentGuardModule } from '../incident-guard/incident-guard.module';
import { IncidentIngestModule } from '../incident-ingest/incident-ingest.module';
import { TunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { IncidentAdminController } from './controllers/incident-admin.controller';
import { IncidentAdminDeniedFilter } from './filters/incident-admin-denied.filter';
import { IncidentAdminRepository } from './repositories/incident-admin.repository';
import { IncidentQuarantineRepository } from './repositories/incident-quarantine.repository';
import { IncidentAdminService } from './services/incident-admin.service';
import { IncidentQuarantineService } from './services/incident-quarantine.service';

@Module({
  imports: [
    IncidentGuardModule,
    IncidentIngestModule,
    IncidentGroupingModule,
    TunableSettingsModule,
    IncidentFixesModule,
  ],
  controllers: [IncidentAdminController],
  providers: [
    IncidentAdminDeniedFilter,
    IncidentAdminRepository,
    IncidentQuarantineRepository,
    IncidentAdminService,
    IncidentQuarantineService,
  ],
})
export class IncidentAdminModule {}
