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
    return this.prisma.incidentEvent.findFirst({
      where: { eventId, userId },
      select: { eventId: true, receivedAt: true },
    });
  }

  /** Newest first, starting after `position`. */
  async findPage(
    userId: string,
    position: OwnIncidentPosition | null,
    take: number,
  ): Promise<OwnIncidentEventRow[]> {
    return this.prisma.incidentEvent.findMany({
      where: {
        userId,
        ...(position === null
          ? {}
          : {
              OR: [
                { receivedAt: { lt: position.receivedAt } },
                { receivedAt: position.receivedAt, eventId: { lt: position.eventId } },
              ],
            }),
      },
      select: OWN_INCIDENT_EVENT_SELECT,
      orderBy: [{ receivedAt: 'desc' }, { eventId: 'desc' }],
      take,
    });
  }

  /** Deletes every event of the account, quarantined ones too. The counts keep no link to the account. */
  async deleteEvents(userId: string, audit: OwnIncidentDeletionAudit): Promise<number> {
    return this.prisma.$transaction(async (transaction) => {
      const { count } = await transaction.incidentEvent.deleteMany({ where: { userId } });
      await audit(transaction, count);
      return count;
    });
  }

  /** Account erasure: the events go, and the account id leaves every column that only names who acted. */
  async eraseAccount(userId: string): Promise<number> {
    const [events] = await this.prisma.$transaction([
      this.prisma.incidentEvent.deleteMany({ where: { userId } }),
      this.prisma.incidentAudit.updateMany({ where: { actorId: userId }, data: { actorId: null } }),
      this.prisma.incidentConfig.updateMany({
        where: { updatedBy: userId },
        data: { updatedBy: null },
      }),
      this.prisma.tunableSetting.updateMany({
        where: { updatedByUserId: userId },
        data: { updatedByUserId: null },
      }),
      this.prisma.tunableSettingHistory.updateMany({
        where: { actorUserId: userId },
        data: { actorUserId: null },
      }),
    ]);
    return events.count;
  }

  /** Takes the account off the enrolment list. False when the list changed meanwhile: the event is retried. */
  async removeEnrolment(userId: string): Promise<boolean> {
    const row = await this.prisma.incidentConfig.findUnique({
      where: { key: IncidentConfigKey.ENROLLED_USERS },
    });
    const ids = row?.value.split(',') ?? [];
    if (row === null || !ids.includes(userId)) return true;
    const { count } = await this.prisma.incidentConfig.updateMany({
      where: { key: row.key, version: row.version },
      data: {
        value: ids.filter((id) => id !== userId).join(','),
        version: { increment: 1 },
      },
    });
    return count === 1;
  }
}
