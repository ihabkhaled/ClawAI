import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import {
  applySettingUpdate,
  CachedSettingsReader,
  redactHistory,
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
import { Permission } from '@claw/shared-types';

import { BusinessException } from '../../../common/errors';
import { RolesService } from '../../roles/services/roles.service';
import type { TunableSettingResetDto, TunableSettingUpdateDto } from '../dto/tunable-settings.dto';
import { TunableSettingsRepository } from '../repositories/tunable-settings.repository';
import { authSettingsRegistry } from '../settings/auth.settings';
import { TunableSettingsAuditService } from './tunable-settings-audit.service';
import { TunableSettingsMetricsSink } from './tunable-settings-metrics.sink';

/**
 * Admin access to the settings this service owns. Rules (bounds, permission, reason, relations, version)
 * are the shared package's; this class supplies the store, the viewer's permissions, the cache refresh and
 * the audit line. A refused change is thrown as a `BusinessException` carrying the package's code, status
 * and bounds. Nothing is clamped: an out-of-range value is a 400.
 */
@Injectable()
export class TunableSettingsService {
  private readonly logger = new Logger(TunableSettingsService.name);

  constructor(
    private readonly repository: TunableSettingsRepository,
    private readonly roles: RolesService,
    private readonly reader: CachedSettingsReader,
    private readonly audit: TunableSettingsAuditService,
    private readonly metrics: TunableSettingsMetricsSink,
  ) {}

  /** Every definition with its bounds, default, current value, version and source, plus any orphan row. */
  async list(userId: string): Promise<SettingListResponse> {
    const [actor, rows] = await Promise.all([this.actorFor(userId), this.repository.list()]);
    const byKey = new Map(rows.map((row) => [row.key, row]));
    const items: SettingView[] = authSettingsRegistry.definitions.map((definition) =>
      toSettingView(definition, byKey.get(definition.key), actor),
    );
    const orphans = rows
      .filter((row) => !authSettingsRegistry.has(row.key))
      .map((row) => toOrphanSettingView(row));
    return { scope: authSettingsRegistry.scope, items: [...items, ...orphans] };
  }

  async update(userId: string, key: string, dto: TunableSettingUpdateDto): Promise<SettingView> {
    const actor = await this.actorFor(userId);
    const before = await this.repository.find(key);
    const result = await applySettingUpdate(
      this.repository,
      authSettingsRegistry,
      { key, value: dto.value, reason: dto.reason, expectedVersion: dto.expectedVersion },
      actor,
    );
    const view = await this.finish(result, key);
    if (view.version !== (before?.version ?? 0)) {
      this.metrics.recordChange(key);
      await this.recordAudit(userId, key, SettingChangeAction.Update);
    }
    return view;
  }

  async reset(userId: string, key: string, dto: TunableSettingResetDto): Promise<SettingView> {
    const actor = await this.actorFor(userId);
    const before = await this.repository.find(key);
    const result = await resetSetting(
      this.repository,
      authSettingsRegistry,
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
      await this.recordAudit(userId, key, SettingChangeAction.Reset);
    }
    return view;
  }

  /** A confidential key's history reaches a viewer without its values or written reasons. */
  async history(userId: string, key: string, limit: number): Promise<SettingHistoryEntry[]> {
    const [actor, entries] = await Promise.all([
      this.actorFor(userId),
      this.repository.history(key, limit),
    ]);
    return redactHistory(authSettingsRegistry.get(key), entries, actor);
  }

  /** The viewer's real permissions: the guard proves the right to call, this decides `canEdit` per key. */
  private async actorFor(userId: string): Promise<SettingActor> {
    const permissions = await this.roles.resolvePermissionsForRequest(userId);
    return {
      id: userId,
      canEdit: permissions.includes(Permission.ADMIN_SETTINGS_MANAGE),
      permissions,
    };
  }

  /** Throws the refusal; on success refreshes this replica's cache at once (others converge within the TTL). */
  private async finish(result: SettingMutationResult, key: string): Promise<SettingView> {
    if (!result.ok) {
      const { error } = result;
      throw new BusinessException(error.message, error.code, result.status as HttpStatus, {
        ...(error.min === undefined ? {} : { min: error.min }),
        ...(error.max === undefined ? {} : { max: error.max }),
        ...(error.currentVersion === undefined ? {} : { currentVersion: error.currentVersion }),
      });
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
