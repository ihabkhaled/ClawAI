import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import type { PrismaSession } from '../../../generated/prisma/client';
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
    return this.prisma.orm.public.IncidentEvent.where({
      groupedAt: null,
      trustStatus: IncidentTrustStatus.VALIDATED,
    })
      .where((event) => event.eventId.in([...eventIds]))
      .select(...INCIDENT_GROUPING_SELECT)
      .all();
  }

  /**
   * Counts a group once, whatever the number of deliveries. The first statement claims the events: a second delivery,
   * also one running at the same moment on another replica, waits for those row locks and then claims nothing.
   * Everything else covers only the claimed rows and runs in the same transaction, so a crash leaves them unclaimed.
   * Returns how many events this call grouped.
   */
  async applyGroup(group: IncidentGroup, groupedAt: Date): Promise<number> {
    return this.prisma.transaction(async (transaction) => {
      const claimed = await transaction.orm.public.IncidentEvent.where({
        groupedAt: null,
        trustStatus: IncidentTrustStatus.VALIDATED,
      })
        .where((event) => event.eventId.in(group.eventIds))
        .select('eventId', 'attempt')
        .updateAll({ groupedAt });
      if (claimed.length === 0) return 0;
      const count = countOccurrences(group.outcome, claimed);
      if (group.incident !== null) {
        const incidentId = await this.countIncident(transaction, group, group.incident, count);
        await transaction.orm.public.IncidentEvent.where((event) =>
          event.eventId.in(claimed.map(({ eventId }) => eventId)),
        ).updateAndCount({ incidentId });
        await this.addToCounter(transaction, group, group.incident.fingerprint, count);
      }
      // Always last: every transaction takes its locks in the same order.
      await this.addToCounter(transaction, group, group.feature, count);
      return claimed.length;
    });
  }

  private async countIncident(
    transaction: PrismaSession,
    group: IncidentGroup,
    identity: IncidentGroupIdentity,
    count: number,
  ): Promise<string> {
    // The insert waits for a concurrent one, and either write locks the row: the update after it cannot race.
    const created = await transaction.orm.public.Incident.createAndCount(
      [
        {
          ...identity,
          count,
          firstSeenAt: group.firstSeenAt,
          lastSeenAt: group.lastSeenAt,
          severity: group.severity,
          affectedVersions:
            identity.fingerprint === INCIDENT_OVERFLOW_FINGERPRINT ? [] : [identity.version],
        },
      ],
      { onConflict: 'skip' },
    );
    const same = transaction.orm.public.Incident.where(identity);
    if (created === 0) {
      await same.updateAndCount((row, { fns }) => ({
        count: fns.raw`${row.count} + ${count}`.returns('pg/int4@1'),
      }));
    }
    const incident = requireRow(await same.first(), 'Incident');
    requireRow(
      await transaction.orm.public.Incident.where({ id: incident.id }).updateFirst({
        firstSeenAt: earlierDate(incident.firstSeenAt, group.firstSeenAt),
        lastSeenAt: laterDate(incident.lastSeenAt, group.lastSeenAt),
        severity: higherIncidentSeverity(incident.severity, group.severity),
      }),
      'Incident',
    );
    return incident.id;
  }

  private async addToCounter(
    transaction: PrismaSession,
    { day, outcome }: IncidentGroup,
    fingerprint: string,
    count: number,
  ): Promise<void> {
    const utcDay = day.toISOString().slice(0, 10);
    const created = await transaction.orm.public.IncidentCounter.createAndCount(
      [{ day: utcDay, fingerprint, outcome, count }],
      { onConflict: 'skip' },
    );
    if (created === 1) return;
    const updated = await transaction.orm.public.IncidentCounter.where({
      day: utcDay,
      fingerprint,
      outcome,
    }).updateFirst((row, { fns }) => ({
      count: fns.raw`${row.count} + ${count}`.returns('pg/int4@1'),
    }));
    // Gone between the two statements: roll back, so the delivery is retried and nothing is lost.
    requireRow(updated, 'IncidentCounter');
  }
}
