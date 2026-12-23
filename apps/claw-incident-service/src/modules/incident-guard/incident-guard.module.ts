import { Module } from '@nestjs/common';

import {
  INCIDENT_AUDIT,
  INCIDENT_BUDGETS,
  INCIDENT_CONFIG,
  INCIDENT_NONCES,
} from '../incidents/constants/incident-tokens.constants';
import { TunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { IncidentAuditRepository } from './repositories/incident-audit.repository';
import { IncidentBudgetRepository } from './repositories/incident-budget.repository';
import { IncidentConfigRepository } from './repositories/incident-config.repository';
import { IncidentNonceRepository } from './repositories/incident-nonce.repository';
import { IncidentConfigService } from './services/incident-config.service';

/** Budgets, nonces, kill switches and audit: what every intake route asks before it does anything. */
@Module({
  imports: [TunableSettingsModule],
  providers: [
    IncidentAuditRepository,
    IncidentBudgetRepository,
    IncidentConfigRepository,
    IncidentConfigService,
    IncidentNonceRepository,
    { provide: INCIDENT_AUDIT, useExisting: IncidentAuditRepository },
    { provide: INCIDENT_BUDGETS, useExisting: IncidentBudgetRepository },
    { provide: INCIDENT_CONFIG, useExisting: IncidentConfigService },
    { provide: INCIDENT_NONCES, useExisting: IncidentNonceRepository },
  ],
  exports: [INCIDENT_AUDIT, INCIDENT_BUDGETS, INCIDENT_CONFIG, INCIDENT_NONCES],
})
export class IncidentGuardModule {}
