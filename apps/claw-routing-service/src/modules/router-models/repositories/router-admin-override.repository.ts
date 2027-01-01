import { Injectable, Logger } from '@nestjs/common';
import type { InputJsonValue } from '../../../common/types/database-json.types';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type RouterAdminOverrideRecord } from '../types/router-model-registry.types';
import { mapPrismaOverrideToRecord } from '../utilities/router-admin-override-record.utility';

@Injectable()
export class RouterAdminOverrideRepository {
  private readonly logger = new Logger(RouterAdminOverrideRepository.name);

  constructor(private readonly prisma: PrismaService) {}

  async listByProfileId(
    profileId: string,
    onlyActive = true,
  ): Promise<RouterAdminOverrideRecord[]> {
    this.logger.debug(`listByProfileId profileId=${profileId} onlyActive=${onlyActive}`);
    const rows = await this.prisma.orm.public.RouterAdminOverride.where({ profileId })
      .with((query) => (onlyActive ? query.where({ isActive: true }) : query))
      .orderBy((override) => override.setAt.desc())
      .all();
    return rows.map(mapPrismaOverrideToRecord);
  }

  /** The fields an admin pinned, for many profiles in one read. */
  async listActiveFields(
    profileIds: readonly string[],
  ): Promise<Array<{ profileId: string; fieldName: string }>> {
    return profileIds.length === 0
      ? []
      : this.prisma.orm.public.RouterAdminOverride.where({ isActive: true })
          .where((override) => override.profileId.in([...profileIds]))
          .select('profileId', 'fieldName')
          .all();
  }

  async upsertOverride(input: {
    profileId: string;
    fieldName: string;
    fieldValue: unknown;
    reason?: string;
    setBy: string;
  }): Promise<RouterAdminOverrideRecord> {
    this.logger.log(
      `upsertOverride profileId=${input.profileId} fieldName=${input.fieldName} setBy=${input.setBy}`,
    );
    const row = await this.prisma.orm.public.RouterAdminOverride.upsert({
      create: {
        profileId: input.profileId,
        fieldName: input.fieldName,
        fieldValue: input.fieldValue as InputJsonValue,
        reason: input.reason ?? null,
        setBy: input.setBy,
        isActive: true,
      },
      update: {
        fieldValue: input.fieldValue as InputJsonValue,
        reason: input.reason ?? null,
        setBy: input.setBy,
        isActive: true,
        setAt: new Date(),
      },
      conflictOn: ['profileId', 'fieldName'],
    });
    return mapPrismaOverrideToRecord(row);
  }

  async deactivate(profileId: string, fieldName: string): Promise<void> {
    this.logger.log(`deactivate profileId=${profileId} fieldName=${fieldName}`);
    await this.prisma.orm.public.RouterAdminOverride.where({ profileId, fieldName }).updateAndCount(
      { isActive: false },
    );
  }
}
