import { Inject, Injectable, Logger } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import {
  INCIDENT_AUDIT,
  INCIDENT_CONFIG,
} from '../../incidents/constants/incident-tokens.constants';
import type {
  IncidentAdminListDto,
  UpdateIncidentConfigDto,
} from '../../incidents/dto/incident-admin.dto';
import type { IncidentRowPageDto } from '../../incidents/dto/incident-page.dto';
import { IncidentAuditAction } from '../../incidents/enums/incident-audit-action.enum';
import { IncidentErrorCode } from '../../incidents/enums/incident-error-code.enum';
import type { IncidentAuditView } from '../../incidents/types/incident-audit.types';
import type { IncidentConfigView } from '../../incidents/types/incident-config.types';
import type {
  IncidentAuditPort,
  IncidentConfigPort,
} from '../../incidents/types/incident-ports.types';
import type { IncidentPage, IncidentView } from '../../incidents/types/incident-view.types';
import { incidentException } from '../../incidents/utilities/incident-error.utility';
import { toIncidentPage } from '../../incidents/utilities/incident-page.utility';
import { incidentSettingsRegistry } from '../../tunable-settings/settings/incident.settings';
import { INCIDENT_LIST_AUDIT_TARGET } from '../constants/incident-admin.constants';
import { IncidentAdminRepository } from '../repositories/incident-admin.repository';
import {
  toIncidentAuditView,
  toIncidentView,
  toStoredConfigValue,
} from '../utilities/incident-admin-view.utility';

/** Every read of incidents or of the audit trail is recorded BEFORE it is answered: no record, no data. */
@Injectable()
export class IncidentAdminService {
  private readonly logger = new Logger(IncidentAdminService.name);

  constructor(
    private readonly repository: IncidentAdminRepository,
    private readonly settings: CachedSettingsReader,
    @Inject(INCIDENT_CONFIG) private readonly config: IncidentConfigPort,
    @Inject(INCIDENT_AUDIT) private readonly audit: IncidentAuditPort,
  ) {}

  async listConfig(): Promise<IncidentConfigView[]> {
    this.logger.debug('listConfig');
    return this.config.list();
  }

  /** The config port writes the audit row in the same transaction as the change. */
  async updateConfig(actorId: string, dto: UpdateIncidentConfigDto): Promise<IncidentConfigView> {
    const view = await this.config.update({
      key: dto.key,
      value: toStoredConfigValue(dto.value),
      expectedVersion: dto.expectedVersion,
      reason: dto.reason,
      actorId,
    });
    this.logger.log(`updateConfig: key=${dto.key} version=${String(view.version)}`);
    return view;
  }

  async listIncidents(
    actorId: string,
    page: IncidentAdminListDto,
  ): Promise<IncidentPage<IncidentView>> {
    this.logger.debug(`listIncidents: limit=${String(page.limit)}`);
    const position =
      page.cursor === undefined ? null : await this.repository.findIncident(page.cursor);
    this.requireCursor(page.cursor, position);
    const rows = await this.repository.findIncidents(page.state, position, page.limit + 1);
    await this.audit.record({
      actorId,
      action: IncidentAuditAction.INCIDENTS_LISTED,
      target: INCIDENT_LIST_AUDIT_TARGET,
    });
    const floor = this.settings.get(incidentSettingsRegistry.settings.smallCountFloor);
    return toIncidentPage(
      rows,
      page.limit,
      ({ id }) => id,
      (row) => toIncidentView(row, floor),
    );
  }

  async readIncident(actorId: string, id: string): Promise<IncidentView> {
    this.logger.debug(`readIncident: id=${id}`);
    const row = await this.repository.findIncident(id);
    if (row === null) throw incidentException(IncidentErrorCode.NOT_FOUND);
    await this.audit.record({ actorId, action: IncidentAuditAction.INCIDENT_READ, target: id });
    return toIncidentView(
      row,
      this.settings.get(incidentSettingsRegistry.settings.smallCountFloor),
    );
  }

  async listAudit(
    actorId: string,
    page: IncidentRowPageDto,
  ): Promise<IncidentPage<IncidentAuditView>> {
    this.logger.debug(`listAudit: limit=${String(page.limit)}`);
    const position =
      page.cursor === undefined ? null : await this.repository.findAuditRow(page.cursor);
    this.requireCursor(page.cursor, position);
    const rows = await this.repository.findAuditRows(position, page.limit + 1);
    await this.audit.record({
      actorId,
      action: IncidentAuditAction.AUDIT_LISTED,
      target: INCIDENT_LIST_AUDIT_TARGET,
    });
    return toIncidentPage(rows, page.limit, ({ id }) => id, toIncidentAuditView);
  }

  private requireCursor(cursor: string | undefined, position: object | null): void {
    if (cursor !== undefined && position === null) {
      throw incidentException(IncidentErrorCode.NOT_FOUND);
    }
  }
}
