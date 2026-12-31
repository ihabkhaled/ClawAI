import { and, or } from '@prisma/orm-postgres/orm-client';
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
    return this.prisma.orm.public.IncidentEvent.where({
      eventId,
      trustStatus: IncidentTrustStatus.QUARANTINED,
    })
      .select(...QUARANTINED_EVENT_SELECT)
      .first();
  }

  /** Newest first, starting after `position`. */
  async findPage(
    position: QuarantinePosition | null,
    take: number,
  ): Promise<QuarantinedEventRow[]> {
    return this.prisma.orm.public.IncidentEvent.where({
      trustStatus: IncidentTrustStatus.QUARANTINED,
    })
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
      .select(...QUARANTINED_EVENT_SELECT)
      .orderBy([(event) => event.receivedAt.desc(), (event) => event.eventId.desc()])
      .limit(take)
      .all();
  }

  /** Stores the decision with its audit row. False when the event is gone or another operator was first. */
  async decide({ eventId, text, audit }: QuarantineDecision): Promise<boolean> {
    return this.prisma.transaction(async (transaction) => {
      const count = await transaction.orm.public.IncidentEvent.where({
        eventId,
        trustStatus: IncidentTrustStatus.QUARANTINED,
      }).updateAndCount({
        sanitizedMessage: text.message,
        logTail: text.logTail,
        sanitizerFlags: text.flags,
        trustStatus: text.trustStatus,
        quarantineReason: text.quarantineReason,
      });
      if (count === 0) return false;
      await audit(transaction);
      return true;
    });
  }
}
