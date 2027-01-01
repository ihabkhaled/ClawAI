import { and, or } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';

import type { Incident, IncidentAudit } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { IncidentAdminListDto } from '../../incidents/dto/incident-admin.dto';

/** Reads of the groups and of the audit trail. The audit table is only ever read here: rows are never changed. */
@Injectable()
export class IncidentAdminRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findIncident(id: string): Promise<Incident | null> {
    return this.prisma.orm.public.Incident.where({ id }).first();
  }

  /** Most recently seen first, starting after `position`. */
  async findIncidents(
    state: IncidentAdminListDto['state'],
    position: Incident | null,
    take: number,
  ): Promise<Incident[]> {
    return this.prisma.orm.public.Incident.with((query) =>
      state === undefined ? query : query.where({ state }),
    )
      .with((query) =>
        position === null
          ? query
          : query.where((incident) =>
              or(
                incident.lastSeenAt.lt(position.lastSeenAt),
                and(incident.lastSeenAt.eq(position.lastSeenAt), incident.id.lt(position.id)),
              ),
            ),
      )
      .orderBy([(incident) => incident.lastSeenAt.desc(), (incident) => incident.id.desc()])
      .limit(take)
      .all();
  }

  async findAuditRow(id: string): Promise<IncidentAudit | null> {
    return this.prisma.orm.public.IncidentAudit.where({ id }).first();
  }

  /** Newest first, starting after `position`. */
  async findAuditRows(position: IncidentAudit | null, take: number): Promise<IncidentAudit[]> {
    return this.prisma.orm.public.IncidentAudit.with((query) =>
      position === null
        ? query
        : query.where((row) =>
            or(row.at.lt(position.at), and(row.at.eq(position.at), row.id.lt(position.id))),
          ),
    )
      .orderBy([(row) => row.at.desc(), (row) => row.id.desc()])
      .limit(take)
      .all();
  }
}
