import { Injectable } from '@nestjs/common';
import { FilePurpose, type Prisma } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { FILE_MANAGE_KIND_WHERE } from '../constants/file-manage-kind.constants';
import { FILE_MANAGE_ROW_SELECT } from '../constants/file-manage-select.constants';
import { type FileManageCriteria, type FileManageRow } from '../types/file-manage.types';

/** Every read is scoped to one owner's live library files. */
@Injectable()
export class FileManageRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The owner's top-level files that may match, newest first, at most `take`. The name filter lets a
   * few extra rows through and never drops a match; the caller re-checks with `matchesFileQuery`.
   */
  async search(criteria: FileManageCriteria, take: number): Promise<FileManageRow[]> {
    return this.prisma.file.findMany({
      where: {
        ...this.ownedLive(criteria.userId),
        parentFileId: null,
        ...(criteria.query === undefined ? {} : { AND: [this.nameMayMatch(criteria.query)] }),
        ...(criteria.kind === undefined ? {} : FILE_MANAGE_KIND_WHERE[criteria.kind]),
        createdAt: { gte: criteria.createdAfter, lte: criteria.createdBefore },
      },
      orderBy: { createdAt: 'desc' },
      take,
      select: FILE_MANAGE_ROW_SELECT,
    });
  }

  /** Only the ids that are this owner's live files; anything else is simply absent. */
  async findOwned(userId: string, ids: readonly string[]): Promise<FileManageRow[]> {
    return this.prisma.file.findMany({
      where: { ...this.ownedLive(userId), id: { in: [...ids] } },
      select: FILE_MANAGE_ROW_SELECT,
    });
  }

  async findChildIds(userId: string, parentIds: readonly string[]): Promise<string[]> {
    const rows = await this.prisma.file.findMany({
      where: { userId, parentFileId: { in: [...parentIds] } },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  /**
   * A stored name can hold other spaces than the typed one, decomposed accents (macOS) and characters
   * nobody sees. So each word is looked for on its own, in both forms, and every name with a hidden
   * character is a candidate.
   */
  private nameMayMatch(query: string): Prisma.FileWhereInput {
    const words = query.split(/[\s\u200C\u200D]+/u).filter(Boolean);
    const hidden = [
      ...'\u00AD\u061C\u200B\u200C\u200D\u200E\u200F\u2060\uFEFF',
      ...'\u202A\u202B\u202C\u202D\u202E\u2066\u2067\u2068\u2069',
    ];
    return {
      OR: [
        {
          AND: words.map((word) => ({
            OR: [...new Set([word.normalize('NFC'), word.normalize('NFD')])].map((form) => ({
              filename: { contains: form, mode: 'insensitive' as const },
            })),
          })),
        },
        ...hidden.map((character) => ({ filename: { contains: character } })),
      ],
    };
  }

  private ownedLive(userId: string): Prisma.FileWhereInput {
    return {
      userId,
      purpose: FilePurpose.LIBRARY,
      OR: [{ retentionExpiresAt: null }, { retentionExpiresAt: { gt: new Date() } }],
    };
  }
}
