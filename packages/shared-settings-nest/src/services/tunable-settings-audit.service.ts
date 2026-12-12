import { Inject, Injectable } from '@nestjs/common';

import { TUNABLE_SETTINGS_AUDIT_ACTION } from '../constants/tunable-settings.constants';
import { TUNABLE_SETTINGS_AUDIT_PUBLISHER } from '../constants/tunable-settings-tokens.constants';
import type { TunableSettingsAuditPublisher } from '../types/tunable-settings-module.types';
import type { TunableSettingsAuditInput } from '../types/tunable-settings.types';
import { isSecretLikeSettingKey } from '../utilities/tunable-setting-key.utility';

/**
 * The audit line of every settings change and reset (action `settings.changed`, server-logs pipeline). It
 * carries the actor id, the key, the version, the written reason and the old and new value of a number. It
 * never carries the value of a secret-like key. The history table is the authoritative record; this line is
 * what reaches audit-service and the log pipeline, and a failure to send it never fails the change.
 */
@Injectable()
export class TunableSettingsAuditService {
  constructor(
    @Inject(TUNABLE_SETTINGS_AUDIT_PUBLISHER)
    private readonly publisher: TunableSettingsAuditPublisher,
  ) {}

  recordChange(input: TunableSettingsAuditInput): void {
    const values = isSecretLikeSettingKey(input.key)
      ? {}
      : { oldValue: input.oldValue, newValue: input.newValue };
    this.publisher.publish({
      message: `Setting ${input.key} ${input.action} to version ${String(input.version)}`,
      action: TUNABLE_SETTINGS_AUDIT_ACTION,
      actorUserId: input.actorUserId,
      metadata: {
        actorId: input.actorUserId,
        key: input.key,
        change: input.action,
        version: input.version,
        reason: input.reason,
        ...values,
      },
    });
  }
}
