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
    const { ConnectorProviderDefinition, TunableSetting, TunableSettingHistory } =
      this.prisma.orm.public;
    const created = await ConnectorProviderDefinition.where({ createdBy: userId }).updateAndCount({
      createdBy: null,
    });
    const updated = await ConnectorProviderDefinition.where({ updatedBy: userId }).updateAndCount({
      updatedBy: null,
    });
    // The settings history keeps the change and loses the person; no foreign key does it for us.
    await TunableSettingHistory.where({ actorUserId: userId }).updateAndCount({
      actorUserId: null,
    });
    await TunableSetting.where({ updatedByUserId: userId }).updateAndCount({
      updatedByUserId: null,
    });
    return created + updated;
  }
}
