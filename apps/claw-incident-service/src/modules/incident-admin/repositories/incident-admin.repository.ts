import { Injectable } from '@nestjs/common';

import type { Incident, IncidentAudit } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { IncidentAdminListDto } from '../../incidents/dto/incident-admin.dto';

/** Reads of the groups and of the audit trail. The audit table is only ever read here: rows are never changed. */
@Injectable()
export class IncidentAdminRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findIncident(id: string): Promise<Incident | null> {
    return this.prisma.incident.findUnique({ where: { id } });
  }

  /** Most recently seen first, starting after `position`. */
  async findIncidents(
    state: IncidentAdminListDto['state'],
    position: Incident | null,
    take: number,
  ): Promise<Incident[]> {
    return this.prisma.incident.findMany({
      where: {
        ...(state === undefined ? {} : { state }),
        ...(position === null
          ? {}
          : {
              OR: [
                { lastSeenAt: { lt: position.lastSeenAt } },
                { lastSeenAt: position.lastSeenAt, id: { lt: position.id } },
              ],
            }),
      },
      orderBy: [{ lastSeenAt: 'desc' }, { id: 'desc' }],
      take,
    });
  }

  async findAuditRow(id: string): Promise<IncidentAudit | null> {
    return this.prisma.incidentAudit.findUnique({ where: { id } });
  }

  /** Newest first, starting after `position`. */
  async findAuditRows(position: IncidentAudit | null, take: number): Promise<IncidentAudit[]> {
    return this.prisma.incidentAudit.findMany({
      where:
        position === null
          ? {}
          : { OR: [{ at: { lt: position.at } }, { at: position.at, id: { lt: position.id } }] },
      orderBy: [{ at: 'desc' }, { id: 'desc' }],
      take,
    });
  }
}
