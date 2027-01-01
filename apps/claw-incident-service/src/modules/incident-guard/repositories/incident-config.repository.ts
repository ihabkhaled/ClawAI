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
    return this.prisma.orm.public.IncidentConfig.all();
  }

  /** Compare-and-set with its audit row in one transaction. Null when the version is not the expected one. */
  change(change: IncidentConfigChange): Promise<IncidentConfigRow | null> {
    const { key, value, expectedVersion, actorId, reason } = change;
    return this.prisma.transaction(async (transaction) => {
      const current = await transaction.orm.public.IncidentConfig.where({ key }).first();
      if ((current?.version ?? 0) !== expectedVersion) return null;
      // Both writes are conditional, so of two admins who read the same version only one changes the row.
      const written =
        current === null
          ? await transaction.orm.public.IncidentConfig.createAndCount(
              [{ key, value, updatedBy: actorId }],
              { onConflict: 'skip' },
            )
          : await transaction.orm.public.IncidentConfig.where({
              key,
              version: expectedVersion,
            }).updateAndCount((config, { fns }) => ({
              value,
              version: fns.raw`${config.version} + ${1}`.returns('pg/int4@1'),
              updatedBy: actorId,
            }));
      if (written !== 1) return null;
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
      return transaction.orm.public.IncidentConfig.where({ key }).first();
    });
  }
}
