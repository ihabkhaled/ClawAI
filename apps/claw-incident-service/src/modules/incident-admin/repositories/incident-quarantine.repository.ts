import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { IncidentTrustStatus } from '../../incidents/enums/incident-stored.enum';
import { QUARANTINED_EVENT_SELECT } from '../constants/incident-admin.constants';
import type {
  QuarantineDecision,
  QuarantinedEventRow,
  QuarantinePosition,
} from '../types/incident-admin.types';

/** Only quarantined events can be read or changed through this repository. */
@Injectable()
export class IncidentQuarantineRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findOne(eventId: string): Promise<QuarantinedEventRow | null> {
    return this.prisma.incidentEvent.findFirst({
      where: { eventId, trustStatus: IncidentTrustStatus.QUARANTINED },
      select: QUARANTINED_EVENT_SELECT,
    });
  }

  /** Newest first, starting after `position`. */
  async findPage(
    position: QuarantinePosition | null,
    take: number,
  ): Promise<QuarantinedEventRow[]> {
    return this.prisma.incidentEvent.findMany({
      where: {
        trustStatus: IncidentTrustStatus.QUARANTINED,
        ...(position === null
          ? {}
          : {
              OR: [
                { receivedAt: { lt: position.receivedAt } },
                { receivedAt: position.receivedAt, eventId: { lt: position.eventId } },
              ],
            }),
      },
      select: QUARANTINED_EVENT_SELECT,
      orderBy: [{ receivedAt: 'desc' }, { eventId: 'desc' }],
      take,
    });
  }

  /** Stores the decision with its audit row. False when the event is gone or another operator was first. */
  async decide({ eventId, text, audit }: QuarantineDecision): Promise<boolean> {
    return this.prisma.$transaction(async (transaction) => {
      const { count } = await transaction.incidentEvent.updateMany({
        where: { eventId, trustStatus: IncidentTrustStatus.QUARANTINED },
        data: {
          sanitizedMessage: text.message,
          logTail: text.logTail,
          sanitizerFlags: text.flags,
          trustStatus: text.trustStatus,
          quarantineReason: text.quarantineReason,
        },
      });
      if (count === 0) return false;
      await audit(transaction);
      return true;
    });
  }
}
