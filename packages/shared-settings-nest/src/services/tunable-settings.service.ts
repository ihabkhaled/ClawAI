import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  applySettingUpdate,
  CachedSettingsReader,
  resetSetting,
  type SettingHistoryEntry,
  type SettingHistoryWrite,
  type SettingListResponse,
  type SettingMutationResult,
  type SettingView,
  toOrphanSettingView,
  toSettingView,
} from '@claw/shared-settings';

import {
  TUNABLE_SETTINGS_ACTOR_RESOLVER,
  TUNABLE_SETTINGS_OPTIONS,
} from '../constants/tunable-settings-tokens.constants';
import type { TunableSettingResetDto, TunableSettingUpdateDto } from '../dto/tunable-settings.dto';
import { TunableSettingsRepository } from '../repositories/tunable-settings.repository';
import { HistoryRecordingStore } from '../stores/history-recording.store';
import type {
  TunableSettingsActorResolver,
  TunableSettingsModuleOptions,
} from '../types/tunable-settings-module.types';
import type { TunableSettingsCaller } from '../types/tunable-settings.types';
import { toTunableSettingsFailure } from '../utilities/tunable-settings-failure.utility';
import { TunableSettingsAuditService } from './tunable-settings-audit.service';
import { TunableSettingsMetricsSink } from './tunable-settings-metrics.sink';

/**
 * Admin access to the settings the service owns. Rules (bounds, permission, reason, relations, version) are
 * `@claw/shared-settings`'; this class supplies the store, the cache refresh, the metric and the audit line.
 * A refused change is thrown as the service's own exception (built by `createException`) carrying the
 * package's code, status and bounds. Nothing is clamped: an out-of-range value is a 400.
 *
 * The audit line and the change metric come from the history row THIS request wrote in its own transaction
 * (`HistoryRecordingStore`), never from a later read of the history table, and only when a row was written.
 */
@Injectable()
export class TunableSettingsService {
  private readonly logger = new Logger(TunableSettingsService.name);

  constructor(
    private readonly repository: TunableSettingsRepository,
    private readonly reader: CachedSettingsReader,
    private readonly audit: TunableSettingsAuditService,
    private readonly metrics: TunableSettingsMetricsSink,
    @Inject(TUNABLE_SETTINGS_ACTOR_RESOLVER) private readonly actors: TunableSettingsActorResolver,
    @Inject(TUNABLE_SETTINGS_OPTIONS) private readonly options: TunableSettingsModuleOptions,
  ) {}

  /** Every definition with its bounds, default, current value, version and source, plus any orphan row. */
  async list(caller: TunableSettingsCaller): Promise<SettingListResponse> {
    const { registry } = this.options;
    const [actor, rows] = await Promise.all([this.actors.resolve(caller), this.repository.list()]);
    const byKey = new Map(rows.map((row) => [row.key, row]));
    const items: SettingView[] = registry.definitions.map((definition) =>
      toSettingView(definition, byKey.get(definition.key), actor),
    );
    const orphans = rows
      .filter((row) => !registry.has(row.key))
      .map((row) => toOrphanSettingView(row));
    return { scope: registry.scope, items: [...items, ...orphans] };
  }

  async update(
    caller: TunableSettingsCaller,
    key: string,
    dto: TunableSettingUpdateDto,
  ): Promise<SettingView> {
    const actor = await this.actors.resolve(caller);
    const store = new HistoryRecordingStore(this.repository);
    const result = await applySettingUpdate(
      store,
      this.options.registry,
      { key, value: dto.value, reason: dto.reason, expectedVersion: dto.expectedVersion },
      actor,
    );
    const view = await this.finish(result, key);
    this.afterChange(store.recorded(), actor.id);
    return view;
  }

  async reset(
    caller: TunableSettingsCaller,
    key: string,
    dto: TunableSettingResetDto,
  ): Promise<SettingView> {
    const actor = await this.actors.resolve(caller);
    const store = new HistoryRecordingStore(this.repository);
    const result = await resetSetting(
      store,
      this.options.registry,
      {
        key,
        reason: dto.reason,
        ...(dto.expectedVersion === undefined ? {} : { expectedVersion: dto.expectedVersion }),
      },
      actor,
    );
    const view = await this.finish(result, key);
    this.afterChange(store.recorded(), actor.id);
    return view;
  }

  async history(key: string, limit: number): Promise<SettingHistoryEntry[]> {
    return this.repository.history(key, limit);
  }

  /** Throws the refusal; on success refreshes this replica's cache at once (others converge within the TTL). */
  private async finish(result: SettingMutationResult, key: string): Promise<SettingView> {
    if (!result.ok) {
      throw this.options.createException(toTunableSettingsFailure(result.error, result.status));
    }
    await this.reader.invalidate([key]);
    return result.view;
  }

  /**
   * Counts and audits the change this request committed. Nothing was written (an update to the value already
   * stored, a reset of a key with no row): nothing is counted and nothing is audited. Best effort: the history
   * row is already committed, so a failed audit line is logged, never thrown.
   */
  private afterChange(written: SettingHistoryWrite | null, actorUserId: string): void {
    if (written === null) {
      return;
    }
    this.metrics.recordChange(written.key);
    try {
      this.audit.recordChange({
        actorUserId,
        key: written.key,
        action: written.action,
        version: written.version,
        reason: written.reason,
        oldValue: written.oldValue,
        newValue: written.newValue,
      });
    } catch (error: unknown) {
      this.logger.error(
        `afterChange: key=${written.key} not audited - ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }
}
