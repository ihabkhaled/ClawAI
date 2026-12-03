import { Injectable } from '@nestjs/common';
import { type PublishedArtifact } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { ACCOUNT_WRITE_TRANSACTION_OPTIONS } from '../../../common/constants/account-write.constants';
import { isOwnerDeleted } from '../../../common/utilities/account-lock.utility';
import { ARTIFACT_SUMMARY_SELECT } from '../constants/artifact-summary-select.constants';
import { type ArtifactSummaryRow, type CreatePublishedArtifactData } from '../types/artifact.types';

@Injectable()
export class PublishedArtifactsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Null when the owner's account was deleted (ADR-266): nothing is published for it. */
  async create(data: CreatePublishedArtifactData): Promise<ArtifactSummaryRow | null> {
    return this.prisma.$transaction(async (transaction) => {
      const deleted = await isOwnerDeleted(transaction, data.userId);
      return deleted
        ? null
        : transaction.publishedArtifact.create({ data, select: ARTIFACT_SUMMARY_SELECT });
    }, ACCOUNT_WRITE_TRANSACTION_OPTIONS);
  }

  /** Removes up to `limit` pages of one account. Returns how many. */
  async deleteByUser(userId: string, limit: number): Promise<number> {
    const rows = await this.prisma.publishedArtifact.findMany({
      where: { userId },
      select: { id: true },
      take: limit,
    });
    if (rows.length === 0) {
      return 0;
    }
    const result = await this.prisma.publishedArtifact.deleteMany({
      where: { userId, id: { in: rows.map((row) => row.id) } },
    });
    return result.count;
  }

  async findByPublicId(publicId: string): Promise<PublishedArtifact | null> {
    return this.prisma.publishedArtifact.findUnique({ where: { publicId } });
  }

  async findByUser(userId: string, page: number, limit: number): Promise<ArtifactSummaryRow[]> {
    return this.prisma.publishedArtifact.findMany({
      where: { userId },
      select: ARTIFACT_SUMMARY_SELECT,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    });
  }

  async countByUser(userId: string): Promise<number> {
    return this.prisma.publishedArtifact.count({ where: { userId } });
  }

  /** Owner-scoped: another user's id deletes nothing. Returns rows removed. */
  async deleteOwned(id: string, userId: string): Promise<number> {
    const result = await this.prisma.publishedArtifact.deleteMany({ where: { id, userId } });
    return result.count;
  }
}
