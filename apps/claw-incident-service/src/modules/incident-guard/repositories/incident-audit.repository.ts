import { Injectable } from '@nestjs/common';

import type { PrismaSession } from '../../../generated/prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { IncidentAuditEntry } from '../../incidents/types/incident-audit.types';
import type { IncidentAuditPort } from '../../incidents/types/incident-ports.types';

/** Append-only. A failed write rejects, so a change made in the same transaction is rolled back with it. */
@Injectable()
export class IncidentAuditRepository implements IncidentAuditPort {
  constructor(private readonly prisma: PrismaService) {}

  async record(entry: IncidentAuditEntry, transaction?: PrismaSession): Promise<void> {
    await (transaction ?? this.prisma).orm.public.IncidentAudit.select('id').create({
      actorId: entry.actorId,
      action: entry.action,
      target: entry.target,
      before: entry.before ?? null,
      after: entry.after ?? null,
      reason: entry.reason ?? null,
    });
  }
}
