import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type CreateModelEventData, type ModelVisibilityEvent } from '../types/connectors.types';

/** The trail of what syncs changed on models (`connector_model_events`). */
@Injectable()
export class ModelEventsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createMany(events: CreateModelEventData[]): Promise<number> {
    return events.length === 0
      ? 0
      : this.prisma.orm.public.ConnectorModelEvent.createAndCount(events);
  }

  // Newest first, for one model on the given connectors.
  async findRecent(
    connectorIds: string[],
    modelKey: string,
    limit: number,
  ): Promise<ModelVisibilityEvent[]> {
    return this.prisma.orm.public.ConnectorModelEvent.where({ modelKey })
      .where((event) => event.connectorId.in(connectorIds))
      .orderBy((event) => event.createdAt.desc())
      .limit(limit)
      .select(
        'type',
        'beforeKind',
        'afterKind',
        'beforeExposure',
        'afterExposure',
        'reason',
        'createdAt',
      )
      .all();
  }
}
