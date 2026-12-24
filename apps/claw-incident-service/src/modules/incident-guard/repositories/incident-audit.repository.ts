import { Injectable } from '@nestjs/common';

import type { Prisma } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { IncidentAuditEntry } from '../../incidents/types/incident-audit.types';
import type { IncidentAuditPort } from '../../incidents/types/incident-ports.types';

/** Append-only. A failed write rejects, so a change made in the same transaction is rolled back with it. */
@Injectable()
export class IncidentAuditRepository implements IncidentAuditPort {
  constructor(private readonly prisma: PrismaService) {}

  async record(entry: IncidentAuditEntry, transaction?: Prisma.TransactionClient): Promise<void> {
    await (transaction ?? this.prisma).incidentAudit.create({
      data: {
        actorId: entry.actorId,
        action: entry.action,
        target: entry.target,
        before: entry.before ?? null,
        after: entry.after ?? null,
        reason: entry.reason ?? null,
      },
      select: { id: true },
    });
  }
}
