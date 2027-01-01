import { Inject, Injectable, Logger } from '@nestjs/common';
import type {
  SeedRow,
  SettingHistoryEntry,
  SettingHistoryWrite,
  SettingsStore,
  SettingsStoreTransaction,
  SettingUpsertInput,
  StoredSettingRow,
} from '@claw/shared-settings';

import { TUNABLE_SETTINGS_DELETED_ACTOR } from '../constants/tunable-settings.constants';
import { TUNABLE_SETTINGS_PRISMA } from '../constants/tunable-settings-tokens.constants';
import type {
  TunableSettingsPrismaClient,
  TunableSettingsSession,
} from '../types/tunable-settings-prisma.types';
import { toSettingChangeAction, toStoredRow } from '../utilities/tunable-setting-row.utility';

/**
 * The Prisma side of the registry: `SettingsStore` for the shared package's edit helpers, the bulk read the
 * cached reader loads, and the idempotent boot insert. Pure data access; every rule (bounds, permission,
 * reason, relations) lives in `@claw/shared-settings`. It talks to the service's own Prisma client through
 * the structural `TunableSettingsPrismaClient`, so the service's two tables (`tunable_settings`,
 * `tunable_setting_history`) are the only contract.
 */
@Injectable()
export class TunableSettingsRepository implements SettingsStore {
  private readonly logger = new Logger(TunableSettingsRepository.name);

  constructor(
    @Inject(TUNABLE_SETTINGS_PRISMA) private readonly prisma: TunableSettingsPrismaClient,
  ) {}

  async list(): Promise<StoredSettingRow[]> {
    return this.listIn(this.prisma);
  }

  async find(key: string): Promise<StoredSettingRow | null> {
    return this.findIn(this.prisma, key);
  }

  async history(key: string, limit: number): Promise<SettingHistoryEntry[]> {
    const rows = await this.prisma.orm.public.TunableSettingHistory.where({ key })
      .orderBy([(entry) => entry.createdAt.desc(), (entry) => entry.id.desc()])
      .limit(limit)
      .all();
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
    return this.prisma.transaction(async (client) => work(this.bind(client)));
  }

  /**
   * One row per definition that has none yet. A conflicting key is skipped, never updated: a stored value is
   * never overwritten by a deploy, and two replicas booting together cannot collide. A key that was reset
   * (row deleted) comes back above every version its history held. Returns how many rows this call inserted.
   */
  async insertDefaults(rows: readonly SeedRow[]): Promise<number> {
    if (rows.length === 0) return 0;
    const stored = new Set((await this.list()).map((row) => row.key));
    let inserted = 0;
    for (const row of rows.filter(({ key }) => !stored.has(key))) {
      inserted += await this.insertAboveHistory(this.prisma, { ...row, actor: null });
    }
    this.logger.debug(
      `insertDefaults: offered=${String(rows.length)} inserted=${String(inserted)}`,
    );
    return inserted;
  }

  private async listIn(session: TunableSettingsSession): Promise<StoredSettingRow[]> {
    const rows = await session.orm.public.TunableSetting.orderBy((row) => row.key.asc()).all();
    return rows.map(toStoredRow);
  }

  private async findIn(
    session: TunableSettingsSession,
    key: string,
  ): Promise<StoredSettingRow | null> {
    const row = await session.orm.public.TunableSetting.where({ key }).first();
    return row === null ? null : toStoredRow(row);
  }

  private bind(session: TunableSettingsSession): SettingsStoreTransaction {
    return {
      find: (key) => this.findIn(session, key),
      list: () => this.listIn(session),
      upsertWithVersion: (input) => this.compareAndSet(session, input),
      delete: async (key, expectedVersion) => {
        const removed = await session.orm.public.TunableSetting.where({
          key,
          version: expectedVersion,
        }).deleteAndCount();
        return removed > 0;
      },
      appendHistory: async (entry: SettingHistoryWrite) => {
        await session.orm.public.TunableSettingHistory.create({
          key: entry.key,
          action: entry.action,
          oldValue: entry.oldValue,
          newValue: entry.newValue,
          version: entry.version,
          reason: entry.reason,
          actorUserId: entry.actor,
        });
      },
    };
  }

  /** Writes only when the stored version is still the one the caller read; null when it moved on. */
  private async compareAndSet(
    session: TunableSettingsSession,
    input: SettingUpsertInput,
  ): Promise<StoredSettingRow | null> {
    const written =
      input.expectedVersion === 0
        ? await this.insertAboveHistory(session, input)
        : await session.orm.public.TunableSetting.where({
            key: input.key,
            version: input.expectedVersion,
          }).updateAndCount({
            value: input.value,
            version: input.expectedVersion + 1,
            updatedByUserId: input.actor,
          });
    return written === 0 ? null : this.findIn(session, input.key);
  }

  /**
   * Inserts one row and answers how many were written: a concurrent first write that already holds the key is
   * a lost race (0), not an error. A key that was reset comes back ABOVE every version its history ever held,
   * so a page that read an older version can never match a re-created row (the version never goes backwards).
   */
  private async insertAboveHistory(
    session: TunableSettingsSession,
    row: { key: string; value: string; defaultHash: string; actor: string | null },
  ): Promise<number> {
    const { latest } = await session.orm.public.TunableSettingHistory.where({
      key: row.key,
    }).aggregate((agg) => ({ latest: agg.max('version') }));
    return session.orm.public.TunableSetting.createAndCount(
      [
        {
          key: row.key,
          value: row.value,
          version: (latest ?? 0) + 1,
          defaultHash: row.defaultHash,
          updatedByUserId: row.actor,
        },
      ],
      { onConflict: 'skip' },
    );
  }
}
