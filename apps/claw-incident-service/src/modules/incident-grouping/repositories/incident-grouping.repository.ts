import { Injectable } from '@nestjs/common';

import type { Prisma } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { INCIDENT_OVERFLOW_FINGERPRINT } from '../../incidents/constants/incident-redis.constants';
import { IncidentTrustStatus } from '../../incidents/enums/incident-stored.enum';
import { INCIDENT_GROUPING_SELECT } from '../constants/incident-grouping.constants';
import type {
  IncidentGroup,
  IncidentGroupIdentity,
  IncidentGroupingEvent,
} from '../types/incident-grouping.types';
import {
  countOccurrences,
  earlierDate,
  higherIncidentSeverity,
  laterDate,
} from '../utilities/incident-fingerprint.utility';

@Injectable()
export class IncidentGroupingRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The named events that still wait to be grouped. Quarantined and deleted ones are not returned. */
  async findWaiting(eventIds: readonly string[]): Promise<IncidentGroupingEvent[]> {
    return this.prisma.incidentEvent.findMany({
      where: {
        eventId: { in: [...eventIds] },
        groupedAt: null,
        trustStatus: IncidentTrustStatus.VALIDATED,
      },
      select: INCIDENT_GROUPING_SELECT,
    });
  }

  /**
   * Counts a group once, whatever the number of deliveries. The first statement claims the events: a second delivery,
   * also one running at the same moment on another replica, waits for those row locks and then claims nothing.
   * Everything else covers only the claimed rows and runs in the same transaction, so a crash leaves them unclaimed.
   * Returns how many events this call grouped.
   */
  async applyGroup(group: IncidentGroup, groupedAt: Date): Promise<number> {
    return this.prisma.$transaction(async (transaction) => {
      const claimed = await transaction.incidentEvent.updateManyAndReturn({
        where: {
          eventId: { in: group.eventIds },
          groupedAt: null,
          trustStatus: IncidentTrustStatus.VALIDATED,
        },
        data: { groupedAt },
        select: { eventId: true, attempt: true },
      });
      if (claimed.length === 0) return 0;
      const count = countOccurrences(group.outcome, claimed);
      if (group.incident !== null) {
        const incidentId = await this.countIncident(transaction, group, group.incident, count);
        await transaction.incidentEvent.updateMany({
          where: { eventId: { in: claimed.map(({ eventId }) => eventId) } },
          data: { incidentId },
        });
        await this.addToCounter(transaction, group, group.incident.fingerprint, count);
      }
      // Always last: every transaction takes its locks in the same order.
      await this.addToCounter(transaction, group, group.feature, count);
      return claimed.length;
    });
  }

  private async countIncident(
    transaction: Prisma.TransactionClient,
    group: IncidentGroup,
    identity: IncidentGroupIdentity,
    count: number,
  ): Promise<string> {
    // One INSERT ... ON CONFLICT DO UPDATE: it also locks the row, so the update after it cannot race.
    const incident = await transaction.incident.upsert({
      where: { fingerprint_component_version: identity },
      create: {
        ...identity,
        count,
        firstSeenAt: group.firstSeenAt,
        lastSeenAt: group.lastSeenAt,
        severity: group.severity,
        affectedVersions:
          identity.fingerprint === INCIDENT_OVERFLOW_FINGERPRINT ? [] : [identity.version],
      },
      update: { count: { increment: count } },
    });
    await transaction.incident.update({
      where: { id: incident.id },
      data: {
        firstSeenAt: earlierDate(incident.firstSeenAt, group.firstSeenAt),
        lastSeenAt: laterDate(incident.lastSeenAt, group.lastSeenAt),
        severity: higherIncidentSeverity(incident.severity, group.severity),
      },
    });
    return incident.id;
  }

  private async addToCounter(
    transaction: Prisma.TransactionClient,
    { day, outcome }: IncidentGroup,
    fingerprint: string,
    count: number,
  ): Promise<void> {
    await transaction.incidentCounter.upsert({
      where: { day_fingerprint_outcome: { day, fingerprint, outcome } },
      create: { day, fingerprint, outcome, count },
      update: { count: { increment: count } },
    });
  }
}
