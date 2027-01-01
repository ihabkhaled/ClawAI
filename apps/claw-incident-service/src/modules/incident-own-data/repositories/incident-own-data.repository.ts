import { and, or } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { IncidentConfigKey } from '../../incidents/enums/incident-config-key.enum';
import { OWN_INCIDENT_EVENT_SELECT } from '../constants/incident-own-data.constants';
import type {
  OwnIncidentDeletionAudit,
  OwnIncidentEventRow,
  OwnIncidentPosition,
} from '../types/incident-own-data.types';

/** Every query carries the account id, so no argument can reach another account's row. */
@Injectable()
export class IncidentOwnDataRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Null for a missing event and for someone else's: the caller cannot tell which. */
  async findPosition(userId: string, eventId: string): Promise<OwnIncidentPosition | null> {
    return this.prisma.orm.public.IncidentEvent.where({ eventId, userId })
      .select('eventId', 'receivedAt')
      .first();
  }

  /** Newest first, starting after `position`. */
  async findPage(
    userId: string,
    position: OwnIncidentPosition | null,
    take: number,
  ): Promise<OwnIncidentEventRow[]> {
    return this.prisma.orm.public.IncidentEvent.where({ userId })
      .with((query) =>
        position === null
          ? query
          : query.where((event) =>
              or(
                event.receivedAt.lt(position.receivedAt),
                and(event.receivedAt.eq(position.receivedAt), event.eventId.lt(position.eventId)),
              ),
            ),
      )
      .select(...OWN_INCIDENT_EVENT_SELECT)
      .orderBy([(event) => event.receivedAt.desc(), (event) => event.eventId.desc()])
      .limit(take)
      .all();
  }

  /** Deletes every event of the account, quarantined ones too. The counts keep no link to the account. */
  async deleteEvents(userId: string, audit: OwnIncidentDeletionAudit): Promise<number> {
    return this.prisma.transaction(async (transaction) => {
      const count = await transaction.orm.public.IncidentEvent.where({ userId }).deleteAndCount();
      await audit(transaction, count);
      return count;
    });
  }

  /** Account erasure: the events go, and the account id leaves every column that only names who acted. */
  async eraseAccount(userId: string): Promise<number> {
    return this.prisma.transaction(async ({ orm }) => {
      const events = await orm.public.IncidentEvent.where({ userId }).deleteAndCount();
      await orm.public.IncidentAudit.where({ actorId: userId }).updateAndCount({ actorId: null });
      await orm.public.IncidentConfig.where({ updatedBy: userId }).updateAndCount({
        updatedBy: null,
      });
      await orm.public.TunableSetting.where({ updatedByUserId: userId }).updateAndCount({
        updatedByUserId: null,
      });
      await orm.public.TunableSettingHistory.where({ actorUserId: userId }).updateAndCount({
        actorUserId: null,
      });
      return events;
    });
  }

  /** Takes the account off the enrolment list. False when the list changed meanwhile: the event is retried. */
  async removeEnrolment(userId: string): Promise<boolean> {
    const row = await this.prisma.orm.public.IncidentConfig.where({
      key: IncidentConfigKey.ENROLLED_USERS,
    }).first();
    const ids = row?.value.split(',') ?? [];
    if (row === null || !ids.includes(userId)) return true;
    const count = await this.prisma.orm.public.IncidentConfig.where({
      key: row.key,
      version: row.version,
    }).updateAndCount((config, { fns }) => ({
      value: ids.filter((id) => id !== userId).join(','),
      version: fns.raw`${config.version} + ${1}`.returns('pg/int4@1'),
    }));
    return count === 1;
  }
}
