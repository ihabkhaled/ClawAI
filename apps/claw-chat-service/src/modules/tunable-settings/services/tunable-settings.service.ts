import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import {
  applySettingUpdate,
  CachedSettingsReader,
  resetSetting,
  type SettingActor,
  SettingChangeAction,
  type SettingHistoryEntry,
  type SettingListResponse,
  type SettingMutationResult,
  type SettingView,
  toOrphanSettingView,
  toSettingView,
} from '@claw/shared-settings';

import { BusinessException } from '../../../common/errors';
import type { TunableSettingResetDto, TunableSettingUpdateDto } from '../dto/tunable-settings.dto';
import { TunableSettingsRepository } from '../repositories/tunable-settings.repository';
import { chatSettingsRegistry } from '../settings/chat.settings';
import { TunableSettingsAuditService } from './tunable-settings-audit.service';
import { TunableSettingsMetricsSink } from './tunable-settings-metrics.sink';

/**
 * Admin access to the settings this service owns. Rules (bounds, permission, reason, relations, version)
 * are the shared package's; this class supplies the store, the cache refresh and the audit line. A refused
 * change is thrown as a `BusinessException` carrying the package's code, status and bounds. Nothing is
 * clamped: an out-of-range value is a 400.
 */
@Injectable()
export class TunableSettingsService {
  private readonly logger = new Logger(TunableSettingsService.name);

  constructor(
    private readonly repository: TunableSettingsRepository,
    private readonly reader: CachedSettingsReader,
    private readonly audit: TunableSettingsAuditService,
    private readonly metrics: TunableSettingsMetricsSink,
  ) {}

  /** Every definition with its bounds, default, current value, version and source, plus any orphan row. */
  async list(actor: SettingActor): Promise<SettingListResponse> {
    this.logger.debug('list: requested');
    const rows = await this.repository.list();
    const byKey = new Map(rows.map((row) => [row.key, row]));
    const items: SettingView[] = chatSettingsRegistry.definitions.map((definition) =>
      toSettingView(definition, byKey.get(definition.key), actor),
    );
    const orphans = rows
      .filter((row) => !chatSettingsRegistry.has(row.key))
      .map((row) => toOrphanSettingView(row));
    return { scope: chatSettingsRegistry.scope, items: [...items, ...orphans] };
  }

  async update(
    actor: SettingActor,
    key: string,
    dto: TunableSettingUpdateDto,
  ): Promise<SettingView> {
    this.logger.debug(`update: key=${key}`);
    const before = await this.repository.find(key);
    const result = await applySettingUpdate(
      this.repository,
      chatSettingsRegistry,
      { key, value: dto.value, reason: dto.reason, expectedVersion: dto.expectedVersion },
      actor,
    );
    const view = await this.finish(result, key);
    if (view.version !== (before?.version ?? 0)) {
      this.metrics.recordChange(key);
      await this.recordAudit(actor.id, key, SettingChangeAction.Update);
    }
    return view;
  }

  async reset(actor: SettingActor, key: string, dto: TunableSettingResetDto): Promise<SettingView> {
    this.logger.debug(`reset: key=${key}`);
    const before = await this.repository.find(key);
    const result = await resetSetting(
      this.repository,
      chatSettingsRegistry,
      {
        key,
        reason: dto.reason,
        ...(dto.expectedVersion === undefined ? {} : { expectedVersion: dto.expectedVersion }),
      },
      actor,
    );
    const view = await this.finish(result, key);
    if (before !== null) {
      this.metrics.recordChange(key);
      await this.recordAudit(actor.id, key, SettingChangeAction.Reset);
    }
    return view;
  }

  async history(key: string, limit: number): Promise<SettingHistoryEntry[]> {
    return this.repository.history(key, limit);
  }

  /** Throws the refusal; on success refreshes this replica's cache at once (others converge within the TTL). */
  private async finish(result: SettingMutationResult, key: string): Promise<SettingView> {
    if (!result.ok) {
      const { error } = result;
      throw new BusinessException(
        error.message,
        error.code,
        result.status as HttpStatus,
        undefined,
        {
          ...(error.min === undefined ? {} : { min: error.min }),
          ...(error.max === undefined ? {} : { max: error.max }),
          ...(error.currentVersion === undefined ? {} : { currentVersion: error.currentVersion }),
        },
      );
    }
    await this.reader.invalidate([key]);
    return result.view;
  }

  /** Best effort: the history row is already committed, so a failed audit line is logged, never thrown. */
  private async recordAudit(
    userId: string,
    key: string,
    action: SettingChangeAction,
  ): Promise<void> {
    try {
      const [entry] = await this.repository.history(key, 1);
      if (entry === undefined) {
        return;
      }
      this.audit.recordChange({
        actorUserId: userId,
        key,
        action,
        version: entry.version,
        reason: entry.reason,
        oldValue: entry.oldValue,
        newValue: entry.newValue,
      });
    } catch (error: unknown) {
      this.logger.error(
        `recordAudit: key=${key} not audited - ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }
}
