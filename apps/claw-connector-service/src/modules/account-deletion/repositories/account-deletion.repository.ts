import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';

/**
 * Connector-service holds no per-user rows: connectors, their models and their health and sync
 * history are platform configuration owned by administrators. The only trace of a person is the
 * author of a provider definition, which is removed here and the definition itself is kept.
 */
@Injectable()
export class AccountDeletionRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Returns how many definitions had the user removed as creator or last editor. */
  async detachProviderDefinitionAuthor(userId: string): Promise<number> {
    const created = await this.prisma.connectorProviderDefinition.updateMany({
      where: { createdBy: userId },
      data: { createdBy: null },
    });
    const updated = await this.prisma.connectorProviderDefinition.updateMany({
      where: { updatedBy: userId },
      data: { updatedBy: null },
    });
    // The settings history keeps the change and loses the person; no foreign key does it for us.
    await this.prisma.tunableSettingHistory.updateMany({
      where: { actorUserId: userId },
      data: { actorUserId: null },
    });
    await this.prisma.tunableSetting.updateMany({
      where: { updatedByUserId: userId },
      data: { updatedByUserId: null },
    });
    return created.count + updated.count;
  }
}
