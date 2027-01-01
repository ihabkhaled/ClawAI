import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type ConnectorHealthEvent } from '../../../generated/prisma';
import { type CreateHealthEventData } from '../types/connectors.types';

@Injectable()
export class HealthEventsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: CreateHealthEventData): Promise<ConnectorHealthEvent> {
    return this.prisma.orm.public.ConnectorHealthEvent.create(data);
  }

  async findByConnectorId(connectorId: string, limit: number): Promise<ConnectorHealthEvent[]> {
    return this.prisma.orm.public.ConnectorHealthEvent.where({ connectorId })
      .orderBy((event) => event.checkedAt.desc())
      .limit(limit)
      .all();
  }
}
