import { and, or } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';

import type { PrismaModels } from '../../../generated/prisma/client';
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
    const rows = await this.prisma.orm.public.IncidentEvent.where((event) =>
      event.expiresAt.lte(now),
    )
      .select('eventId')
      .orderBy((event) => event.expiresAt.asc())
      .limit(take)
      .all();
    if (rows.length === 0) return 0;
    const count = await this.prisma.orm.public.IncidentEvent.where((event) =>
      and(event.eventId.in(rows.map(({ eventId }) => eventId)), event.expiresAt.lte(now)),
    ).deleteAndCount();
    return count;
  }

  async deleteOldCounters(before: Date, take: number): Promise<number> {
    const rows = await this.prisma.orm.public.IncidentCounter.where((counter) =>
      counter.day.lt(before.toISOString().slice(0, 10)),
    )
      .select('id')
      .limit(take)
      .all();
    if (rows.length === 0) return 0;
    const count = await this.prisma.orm.public.IncidentCounter.where((counter) =>
      counter.id.in(rows.map(({ id }) => id)),
    ).deleteAndCount();
    return count;
  }

  /**
   * Replaced and revoked installation keys, once their own date is older than `before`: the revoke time, the end of
   * the grace period, or (when a key has neither) its creation. Active keys are never touched. The date is checked again.
   */
  async deleteInactiveKeys(before: Date, take: number): Promise<number> {
    const rows = await this.inactiveKeys(before).select('id').limit(take).all();
    return rows.length === 0
      ? 0
      : this.inactiveKeys(before)
          .where((key) => key.id.in(rows.map(({ id }) => id)))
          .deleteAndCount();
  }

  /** Groups nobody reported since `before`. The date is checked again: a group seen meanwhile stays. */
  async deleteOldIncidents(before: Date, take: number): Promise<number> {
    const rows = await this.prisma.orm.public.Incident.where((incident) =>
      incident.lastSeenAt.lt(before),
    )
      .select('id')
      .limit(take)
      .all();
    if (rows.length === 0) return 0;
    const count = await this.prisma.orm.public.Incident.where((incident) =>
      and(incident.id.in(rows.map(({ id }) => id)), incident.lastSeenAt.lt(before)),
    ).deleteAndCount();
    return count;
  }

  /** Valid events received before `before` that no delivery grouped, oldest first, after `position`. */
  async findUngrouped(
    before: Date,
    position: IncidentScanPosition | null,
    take: number,
  ): Promise<IncidentScanPosition[]> {
    return this.prisma.orm.public.IncidentEvent.where({
      groupedAt: null,
      trustStatus: IncidentTrustStatus.VALIDATED,
    })
      .where((event) => event.receivedAt.lt(before))
      .with((query) =>
        position === null
          ? query
          : query.where((event) =>
              or(
                event.receivedAt.gt(position.receivedAt),
                and(event.receivedAt.eq(position.receivedAt), event.eventId.gt(position.eventId)),
              ),
            ),
      )
      .select('eventId', 'receivedAt')
      .orderBy([(event) => event.receivedAt.asc(), (event) => event.eventId.asc()])
      .limit(take)
      .all();
  }

  private inactiveKeys(before: Date): ReturnType<PrismaModels['InstallationKey']['where']> {
    return this.prisma.orm.public.InstallationKey.where((key) =>
      or(
        and(key.status.eq(InstallationKeyStatus.REVOKED), key.revokedAt.lt(before)),
        and(key.status.eq(InstallationKeyStatus.ROTATED), key.graceEndsAt.lt(before)),
        and(
          key.status.in([InstallationKeyStatus.REVOKED, InstallationKeyStatus.ROTATED]),
          key.revokedAt.isNull(),
          key.graceEndsAt.isNull(),
          key.createdAt.lt(before),
        ),
      ),
    );
  }
}
