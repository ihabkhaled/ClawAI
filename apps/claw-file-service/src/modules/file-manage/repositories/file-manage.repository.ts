import { and, or } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';
import { FilePurpose } from '../../../generated/prisma';
import { containsPattern } from '../../../common/utilities/like-pattern.utility';
import { type FileCondition } from '../../files/types/file-columns.types';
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
    const { userId, query, createdAfter, createdBefore } = criteria;
    return this.ownedLive(userId)
      .where({ parentFileId: null })
      .with((files) => query !== undefined && files.where(this.nameMayMatch(query)))
      .with(
        (files) =>
          criteria.kind !== undefined && files.where(FILE_MANAGE_KIND_WHERE[criteria.kind]),
      )
      .with(
        (files) =>
          createdAfter !== undefined && files.where((file) => file.createdAt.gte(createdAfter)),
      )
      .with(
        (files) =>
          createdBefore !== undefined && files.where((file) => file.createdAt.lte(createdBefore)),
      )
      .select(...FILE_MANAGE_ROW_SELECT)
      .orderBy((file) => file.createdAt.desc())
      .limit(take)
      .all();
  }

  /** Only the ids that are this owner's live files; anything else is simply absent. */
  async findOwned(userId: string, ids: readonly string[]): Promise<FileManageRow[]> {
    return this.ownedLive(userId)
      .where((file) => file.id.in([...ids]))
      .select(...FILE_MANAGE_ROW_SELECT)
      .all();
  }

  async findChildIds(userId: string, parentIds: readonly string[]): Promise<string[]> {
    const rows = await this.prisma.orm.public.File.where({ userId })
      .where((file) => file.parentFileId.in([...parentIds]))
      .select('id')
      .all();
    return rows.map((row) => row.id);
  }

  /**
   * A stored name can hold other spaces than the typed one, decomposed accents (macOS) and characters
   * nobody sees. So each word is looked for on its own, in both forms, and every name with a hidden
   * character is a candidate.
   */
  private nameMayMatch(query: string): FileCondition {
    const words = query.split(/[\s\u200C\u200D]+/u).filter(Boolean);
    const hidden = [
      ...'\u00AD\u061C\u200B\u200C\u200D\u200E\u200F\u2060\uFEFF',
      ...'\u202A\u202B\u202C\u202D\u202E\u2066\u2067\u2068\u2069',
    ];
    return (file) =>
      or(
        and(
          ...words.map((word) =>
            or(
              ...[...new Set([word.normalize('NFC'), word.normalize('NFD')])].map((form) =>
                file.filename.ilike(containsPattern(form)),
              ),
            ),
          ),
        ),
        ...hidden.map((character) => file.filename.like(containsPattern(character))),
      );
  }

  private ownedLive(userId: string): PrismaService['orm']['public']['File'] {
    return this.prisma.orm.public.File.where({ userId, purpose: FilePurpose.LIBRARY }).where(
      (file) => or(file.retentionExpiresAt.isNull(), file.retentionExpiresAt.gt(new Date())),
    );
  }
}
