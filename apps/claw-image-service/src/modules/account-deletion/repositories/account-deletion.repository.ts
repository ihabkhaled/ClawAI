import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  ACCOUNT_DELETION_BATCH_SIZE,
  ACCOUNT_DELETION_MAX_BATCHES,
} from '../constants/account-deletion.constants';
import { type AccountDeletionCounts } from '../types/account-deletion.types';
import { purgeInBatches } from '../utilities/purge-in-batches.utility';

@Injectable()
export class AccountDeletionRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Hard-deletes every image, video, audio generation and video project of one user, in bounded batches. The
   * asset rows and the image event rows go with them (ON DELETE CASCADE). The stored bytes are not
   * here: every generated file lives in file-service under the same owner id, and its own account
   * purge removes them. Every statement is scoped by the user id, so a second run finds nothing.
   */
  async deleteAllForUser(userId: string): Promise<AccountDeletionCounts> {
    const images = await purgeInBatches(
      async (take) =>
        (
          await this.prisma.orm.public.ImageGeneration.where({ userId })
            .select('id')
            .limit(take)
            .all()
        ).map((row) => row.id),
      async (ids) =>
        this.prisma.orm.public.ImageGeneration.where({ userId })
          .where((generation) => generation.id.in(ids))
          .deleteAndCount(),
      ACCOUNT_DELETION_BATCH_SIZE,
      ACCOUNT_DELETION_MAX_BATCHES,
    );
    const videos = await purgeInBatches(
      async (take) =>
        (
          await this.prisma.orm.public.VideoGeneration.where({ userId })
            .select('id')
            .limit(take)
            .all()
        ).map((row) => row.id),
      async (ids) =>
        this.prisma.orm.public.VideoGeneration.where({ userId })
          .where((generation) => generation.id.in(ids))
          .deleteAndCount(),
      ACCOUNT_DELETION_BATCH_SIZE,
      ACCOUNT_DELETION_MAX_BATCHES,
    );
    const audios = await purgeInBatches(
      async (take) =>
        (
          await this.prisma.orm.public.AudioGeneration.where({ userId })
            .select('id')
            .limit(take)
            .all()
        ).map((row) => row.id),
      async (ids) =>
        this.prisma.orm.public.AudioGeneration.where({ userId })
          .where((generation) => generation.id.in(ids))
          .deleteAndCount(),
      ACCOUNT_DELETION_BATCH_SIZE,
      ACCOUNT_DELETION_MAX_BATCHES,
    );
    const videoProjects = await purgeInBatches(
      async (take) =>
        (
          await this.prisma.orm.public.VideoProject.where({ userId }).select('id').limit(take).all()
        ).map((row) => row.id),
      async (ids) =>
        this.prisma.orm.public.VideoProject.where({ userId })
          .where((project) => project.id.in(ids))
          .deleteAndCount(),
      ACCOUNT_DELETION_BATCH_SIZE,
      ACCOUNT_DELETION_MAX_BATCHES,
    );
    return { images, videos, audios, videoProjects };
  }
}
