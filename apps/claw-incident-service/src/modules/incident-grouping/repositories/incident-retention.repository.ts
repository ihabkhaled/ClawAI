import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  IncidentTrustStatus,
  InstallationKeyStatus,
} from '../../incidents/enums/incident-stored.enum';
import type { IncidentScanPosition } from '../types/incident-grouping.types';

/** Bounded steps of the purge job. Each deletes at most `take` rows, so no step holds many locks. */
@Injectable()
export class IncidentRetentionRepository {
  constructor(private readonly prisma: PrismaService) {}

  async deleteExpiredEvents(now: Date, take: number): Promise<number> {
    const rows = await this.prisma.incidentEvent.findMany({
      where: { expiresAt: { lte: now } },
      select: { eventId: true },
      orderBy: { expiresAt: 'asc' },
      take,
    });
    if (rows.length === 0) return 0;
    const { count } = await this.prisma.incidentEvent.deleteMany({
      where: { eventId: { in: rows.map(({ eventId }) => eventId) }, expiresAt: { lte: now } },
    });
    return count;
  }

  async deleteOldCounters(before: Date, take: number): Promise<number> {
    const rows = await this.prisma.incidentCounter.findMany({
      where: { day: { lt: before } },
      select: { id: true },
      take,
    });
    if (rows.length === 0) return 0;
    const { count } = await this.prisma.incidentCounter.deleteMany({
      where: { id: { in: rows.map(({ id }) => id) } },
    });
    return count;
  }

  /**
   * Replaced and revoked installation keys, once their own date is older than `before`: the revoke time, the end of
   * the grace period, or (when a key has neither) its creation. Active keys are never touched. The date is checked again.
   */
  async deleteInactiveKeys(before: Date, take: number): Promise<number> {
    const where = {
      OR: [
        { status: InstallationKeyStatus.REVOKED, revokedAt: { lt: before } },
        { status: InstallationKeyStatus.ROTATED, graceEndsAt: { lt: before } },
        {
          status: { in: [InstallationKeyStatus.REVOKED, InstallationKeyStatus.ROTATED] },
          revokedAt: null,
          graceEndsAt: null,
          createdAt: { lt: before },
        },
      ],
    };
    const rows = await this.prisma.installationKey.findMany({ where, select: { id: true }, take });
    if (rows.length === 0) return 0;
    const { count } = await this.prisma.installationKey.deleteMany({
      where: { AND: [{ id: { in: rows.map(({ id }) => id) } }, where] },
    });
    return count;
  }

  /** Groups nobody reported since `before`. The date is checked again: a group seen meanwhile stays. */
  async deleteOldIncidents(before: Date, take: number): Promise<number> {
    const rows = await this.prisma.incident.findMany({
      where: { lastSeenAt: { lt: before } },
      select: { id: true },
      take,
    });
    if (rows.length === 0) return 0;
    const { count } = await this.prisma.incident.deleteMany({
      where: { id: { in: rows.map(({ id }) => id) }, lastSeenAt: { lt: before } },
    });
    return count;
  }

  /** Valid events received before `before` that no delivery grouped, oldest first, after `position`. */
  async findUngrouped(
    before: Date,
    position: IncidentScanPosition | null,
    take: number,
  ): Promise<IncidentScanPosition[]> {
    return this.prisma.incidentEvent.findMany({
      where: {
        groupedAt: null,
        trustStatus: IncidentTrustStatus.VALIDATED,
        receivedAt: { lt: before },
        ...(position === null
          ? {}
          : {
              OR: [
                { receivedAt: { gt: position.receivedAt } },
                { receivedAt: position.receivedAt, eventId: { gt: position.eventId } },
              ],
            }),
      },
      select: { eventId: true, receivedAt: true },
      orderBy: [{ receivedAt: 'asc' }, { eventId: 'asc' }],
      take,
    });
  }
}
