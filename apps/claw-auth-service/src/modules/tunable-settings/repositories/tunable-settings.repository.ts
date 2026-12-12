import { Injectable, Logger } from '@nestjs/common';
import type {
  SeedRow,
  SettingHistoryEntry,
  SettingHistoryWrite,
  SettingsStore,
  SettingsStoreTransaction,
  SettingUpsertInput,
  StoredSettingRow,
} from '@claw/shared-settings';
import { randomUUID } from 'node:crypto';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { Prisma } from '../../../generated/prisma';
import { TUNABLE_SETTINGS_DELETED_ACTOR } from '../constants/tunable-settings.constants';
import { toSettingChangeAction, toStoredRow } from '../utilities/tunable-setting-row.utility';

/**
 * The Prisma side of the registry: `SettingsStore` for the shared package's edit helpers, the bulk read the
 * cached reader loads, and the idempotent boot insert. Pure data access; every rule (bounds, permission,
 * reason, relations) lives in `@claw/shared-settings`.
 */
@Injectable()
export class TunableSettingsRepository implements SettingsStore {
  private readonly logger = new Logger(TunableSettingsRepository.name);

  constructor(private readonly prisma: PrismaService) {}

  async list(): Promise<StoredSettingRow[]> {
    const rows = await this.prisma.tunableSetting.findMany({ orderBy: { key: 'asc' } });
    return rows.map(toStoredRow);
  }

  async find(key: string): Promise<StoredSettingRow | null> {
    const row = await this.prisma.tunableSetting.findUnique({ where: { key } });
    return row === null ? null : toStoredRow(row);
  }

  async history(key: string, limit: number): Promise<SettingHistoryEntry[]> {
    const rows = await this.prisma.tunableSettingHistory.findMany({
      where: { key },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
    });
    return rows.map((row) => ({
      key: row.key,
      action: toSettingChangeAction(row.action),
      version: row.version,
      oldValue: row.oldValue,
      newValue: row.newValue,
      reason: row.reason,
      actor: row.actorUserId ?? TUNABLE_SETTINGS_DELETED_ACTOR,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async transaction<T>(work: (tx: SettingsStoreTransaction) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async (client) => work(this.bind(client)));
  }

  /**
   * One row per definition that has none yet. `ON CONFLICT DO NOTHING`, never an upsert: a stored value is
   * never overwritten by a deploy, and two replicas booting together cannot collide. Returns how many
   * rows this call inserted.
   */
  async insertDefaults(rows: readonly SeedRow[]): Promise<number> {
    let inserted = 0;
    for (const row of rows) {
      inserted += await this.prisma.$executeRaw(Prisma.sql`
        INSERT INTO "tunable_settings" ("id", "key", "value", "version", "default_hash", "updated_at")
        VALUES (
          ${randomUUID()}, ${row.key}, ${row.value},
          COALESCE((SELECT MAX("version") FROM "tunable_setting_history" WHERE "key" = ${row.key}), 0) + 1,
          ${row.defaultHash}, CURRENT_TIMESTAMP
        )
        ON CONFLICT ("key") DO NOTHING
      `);
    }
    this.logger.debug(
      `insertDefaults: offered=${String(rows.length)} inserted=${String(inserted)}`,
    );
    return inserted;
  }

  private bind(client: Prisma.TransactionClient): SettingsStoreTransaction {
    return {
      find: async (key) => {
        const row = await client.tunableSetting.findUnique({ where: { key } });
        return row === null ? null : toStoredRow(row);
      },
      list: async () => {
        const rows = await client.tunableSetting.findMany({ orderBy: { key: 'asc' } });
        return rows.map(toStoredRow);
      },
      upsertWithVersion: (input) => this.compareAndSet(client, input),
      delete: async (key, expectedVersion) => {
        const removed = await client.tunableSetting.deleteMany({
          where: { key, version: expectedVersion },
        });
        return removed.count > 0;
      },
      appendHistory: async (entry: SettingHistoryWrite) => {
        await client.tunableSettingHistory.create({
          data: {
            key: entry.key,
            action: entry.action,
            oldValue: entry.oldValue,
            newValue: entry.newValue,
            version: entry.version,
            reason: entry.reason,
            actorUserId: entry.actor,
          },
        });
      },
    };
  }

  /** Writes only when the stored version is still the one the caller read; null when it moved on. */
  private async compareAndSet(
    client: Prisma.TransactionClient,
    input: SettingUpsertInput,
  ): Promise<StoredSettingRow | null> {
    if (input.expectedVersion === 0) {
      // A key that was reset (row deleted) comes back ABOVE every version its history ever held, so a page
      // that read an older version can never match a re-created row.
      const past = await client.tunableSettingHistory.aggregate({
        where: { key: input.key },
        _max: { version: true },
      });
      // skipDuplicates: a concurrent first write that already holds the key is a lost race (null), not an error.
      const created = await client.tunableSetting.createMany({
        data: [
          {
            key: input.key,
            value: input.value,
            version: (past._max.version ?? 0) + 1,
            defaultHash: input.defaultHash,
            updatedByUserId: input.actor,
          },
        ],
        skipDuplicates: true,
      });
      if (created.count === 0) {
        return null;
      }
      const row = await client.tunableSetting.findUnique({ where: { key: input.key } });
      return row === null ? null : toStoredRow(row);
    }
    const updated = await client.tunableSetting.updateMany({
      where: { key: input.key, version: input.expectedVersion },
      data: {
        value: input.value,
        version: input.expectedVersion + 1,
        updatedByUserId: input.actor,
      },
    });
    if (updated.count === 0) {
      return null;
    }
    const row = await client.tunableSetting.findUnique({ where: { key: input.key } });
    return row === null ? null : toStoredRow(row);
  }
}
