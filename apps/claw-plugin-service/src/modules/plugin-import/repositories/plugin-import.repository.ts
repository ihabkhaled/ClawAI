import { isUniqueViolation, requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { ImportAuditAction } from '../../../common/enums/import-audit-action.enum';
import { ImportInstallOutcome } from '../../../common/enums/import-install-outcome.enum';
import { toJsonValue } from '../../../common/utilities/to-json-value.utility';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { IMPORT_QUOTA } from '../constants/plugin-import.constants';
import {
  type DraftRecord,
  type ImportPreview,
  type InstallDraftResult,
  type NewDraft,
  type PluginRecord,
  type PluginRow,
  type StoredDraftFile,
} from '../types/plugin-import.types';

@Injectable()
export class PluginImportRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createDraft(input: NewDraft): Promise<DraftRecord> {
    const now = new Date();
    await this.prisma.orm.public.PluginImportDraft.where({ userId: input.userId })
      .where((draft) => draft.expiresAt.lt(now))
      .deleteAndCount();
    const surplus = await this.prisma.orm.public.PluginImportDraft.where({ userId: input.userId })
      .select('id')
      .orderBy((draft) => draft.createdAt.desc())
      .offset(IMPORT_QUOTA.maxDrafts - 1)
      .all();
    if (surplus.length > 0) {
      await this.prisma.orm.public.PluginImportDraft.where((draft) =>
        draft.id.in(surplus.map((row) => row.id)),
      ).deleteAndCount();
    }
    const expiresAt = new Date(now.getTime() + IMPORT_QUOTA.draftTtlMs);
    const row = await this.prisma.orm.public.PluginImportDraft.create({
      userId: input.userId,
      sourceKind: input.sourceKind,
      sourceRef: input.sourceRef,
      commitSha: input.commitSha,
      checksum: input.checksum,
      preview: toJsonValue(input.preview),
      files: toJsonValue(input.files),
      totalBytes: input.totalBytes,
      expiresAt,
    });
    return { ...input, id: row.id, expiresAt };
  }

  async findDraft(id: string, userId: string): Promise<DraftRecord | null> {
    const row = await this.prisma.orm.public.PluginImportDraft.where({ id, userId })
      .where((draft) => draft.expiresAt.gt(new Date()))
      .first();
    if (row === null) return null;
    return {
      id: row.id,
      userId: row.userId,
      sourceKind: row.sourceKind,
      sourceRef: row.sourceRef,
      commitSha: row.commitSha,
      checksum: row.checksum,
      preview: row.preview as unknown as ImportPreview,
      files: row.files as unknown as StoredDraftFile[],
      totalBytes: row.totalBytes,
      expiresAt: row.expiresAt,
    };
  }

  /**
   * Installs the draft and writes the audit row in one transaction, re-checking the quota inside it.
   * Answers with an outcome; the service turns a refusal into the right error.
   */
  async installDraft(draft: DraftRecord, nameKey: string): Promise<InstallDraftResult> {
    return this.prisma
      .transaction(async (tx): Promise<InstallDraftResult> => {
        const usage = await tx.orm.public.ImportedPlugin.where({ userId: draft.userId }).aggregate(
          (agg) => ({ plugins: agg.count(), bytes: agg.sum('totalBytes') }),
        );
        if (usage.plugins >= IMPORT_QUOTA.maxPlugins) {
          return { outcome: ImportInstallOutcome.QUOTA_PLUGINS };
        }
        const storedBytes = draft.files.reduce(
          (sum, file) => sum + Buffer.byteLength(file.content, 'utf8'),
          0,
        );
        if ((usage.bytes ?? 0) + storedBytes > IMPORT_QUOTA.maxTotalBytes) {
          return { outcome: ImportInstallOutcome.QUOTA_BYTES };
        }
        const row = await tx.orm.public.ImportedPlugin.create({
          userId: draft.userId,
          name: draft.preview.name,
          nameKey,
          version: draft.preview.version,
          sourceKind: draft.sourceKind,
          sourceRef: draft.sourceRef,
          commitSha: draft.commitSha,
          checksum: draft.checksum,
          preview: toJsonValue(draft.preview),
          totalBytes: storedBytes,
          fileCount: draft.files.length,
        });
        if (draft.files.length > 0) {
          await tx.orm.public.ImportedPluginFile.createAndCount(
            draft.files.map((file) => ({
              pluginId: row.id,
              path: file.path,
              content: file.content,
              bytes: Buffer.byteLength(file.content, 'utf8'),
            })),
          );
        }
        await tx.orm.public.PluginImportAudit.create({
          userId: draft.userId,
          action: ImportAuditAction.IMPORT,
          pluginName: draft.preview.name,
          sourceKind: draft.sourceKind,
          sourceRef: draft.sourceRef,
          commitSha: draft.commitSha,
          checksum: draft.checksum,
        });
        await tx.orm.public.PluginImportDraft.where({ id: draft.id }).deleteAndCount();
        return { outcome: ImportInstallOutcome.INSTALLED, record: this.toRecord(row) };
      })
      .catch((error: unknown): Promise<InstallDraftResult> => {
        return isUniqueViolation(error)
          ? Promise.resolve({ outcome: ImportInstallOutcome.DUPLICATE })
          : Promise.reject(error instanceof Error ? error : new Error(String(error)));
      });
  }

  async list(userId: string): Promise<PluginRecord[]> {
    const rows = await this.prisma.orm.public.ImportedPlugin.where({ userId })
      .orderBy((plugin) => plugin.createdAt.desc())
      .limit(IMPORT_QUOTA.maxPlugins)
      .all();
    return rows.map((row) => this.toRecord(row));
  }

  async findOwned(id: string, userId: string): Promise<PluginRecord | null> {
    const row = await this.prisma.orm.public.ImportedPlugin.where({ id, userId }).first();
    return row === null ? null : this.toRecord(row);
  }

  /** Deletes the plugin (files cascade) and audits it; false when the id is not the caller's. */
  async remove(id: string, userId: string): Promise<boolean> {
    return this.prisma.transaction(async (tx) => {
      const row = await tx.orm.public.ImportedPlugin.where({ id, userId }).first();
      if (row === null) return false;
      requireRow(await tx.orm.public.ImportedPlugin.where({ id }).deleteFirst(), 'ImportedPlugin');
      await tx.orm.public.PluginImportAudit.create({
        userId,
        action: ImportAuditAction.REMOVE,
        pluginName: row.name,
        sourceKind: row.sourceKind,
        sourceRef: row.sourceRef,
        commitSha: row.commitSha,
        checksum: row.checksum,
      });
      return true;
    });
  }

  private toRecord(row: PluginRow): PluginRecord {
    return {
      id: row.id,
      name: row.name,
      version: row.version,
      sourceKind: row.sourceKind,
      sourceRef: row.sourceRef,
      commitSha: row.commitSha,
      checksum: row.checksum,
      preview: row.preview as ImportPreview,
      totalBytes: row.totalBytes,
      fileCount: row.fileCount,
      createdAt: row.createdAt,
    };
  }
}
