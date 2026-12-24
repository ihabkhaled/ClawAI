import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { IncidentAuditAction } from '../../incidents/enums/incident-audit-action.enum';
import type { IncidentConfigChange } from '../../incidents/types/incident-config.types';
import type { IncidentConfigRow } from '../types/incident-guard.types';
import { describeConfigValue } from '../utilities/incident-config-value.utility';
import { IncidentAuditRepository } from './incident-audit.repository';

@Injectable()
export class IncidentConfigRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: IncidentAuditRepository,
  ) {}

  async findAll(): Promise<IncidentConfigRow[]> {
    return this.prisma.incidentConfig.findMany();
  }

  /** Compare-and-set with its audit row in one transaction. Null when the version is not the expected one. */
  change(change: IncidentConfigChange): Promise<IncidentConfigRow | null> {
    const { key, value, expectedVersion, actorId, reason } = change;
    return this.prisma.$transaction(async (transaction) => {
      const current = await transaction.incidentConfig.findUnique({ where: { key } });
      if ((current?.version ?? 0) !== expectedVersion) return null;
      // Both writes are conditional, so of two admins who read the same version only one changes the row.
      const written =
        current === null
          ? await transaction.incidentConfig.createMany({
              data: [{ key, value, updatedBy: actorId }],
              skipDuplicates: true,
            })
          : await transaction.incidentConfig.updateMany({
              where: { key, version: expectedVersion },
              data: { value, version: { increment: 1 }, updatedBy: actorId },
            });
      if (written.count !== 1) return null;
      await this.audit.record(
        {
          actorId,
          action: IncidentAuditAction.CONFIG_CHANGED,
          target: key,
          before: describeConfigValue(key, current?.value),
          after: describeConfigValue(key, value),
          reason,
        },
        transaction,
      );
      return transaction.incidentConfig.findUnique({ where: { key } });
    });
  }
}
