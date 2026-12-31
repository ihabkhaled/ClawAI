import { Injectable } from '@nestjs/common';
import { RabbitMQService, StructuredLogger } from '@claw/shared-rabbitmq';
import { EventPattern, LogLevel } from '@claw/shared-types';

import {
  TUNABLE_SETTINGS_AUDIT_ACTION,
  TUNABLE_SETTINGS_AUDIT_SERVICE_NAME,
} from '../constants/tunable-settings.constants';
import { authSettingsRegistry } from '../settings/auth.settings';
import type { TunableSettingsAuditInput } from '../types/tunable-settings.types';
import { isSecretLikeSettingKey } from '../utilities/tunable-setting-key.utility';

/**
 * The audit line of every settings change and reset (action `settings.changed`, server-logs pipeline). It
 * carries the actor id, the key, the version, the written reason and the old and new value of a number. It
 * never carries the value of a secret-like or confidential key, nor the reason of a confidential one, which
 * may name the number. The history table is the authoritative record; this line is what reaches
 * audit-service and the log pipeline, and a failure to send it never fails the change.
 */
@Injectable()
export class TunableSettingsAuditService {
  private readonly structuredLogger: StructuredLogger;

  constructor(rabbitMQService: RabbitMQService) {
    this.structuredLogger = new StructuredLogger(
      rabbitMQService,
      TUNABLE_SETTINGS_AUDIT_SERVICE_NAME,
      EventPattern.LOG_SERVER,
      TunableSettingsAuditService.name,
    );
  }

  recordChange(input: TunableSettingsAuditInput): void {
    const confidential = authSettingsRegistry.get(input.key)?.confidential === true;
    const values =
      confidential || isSecretLikeSettingKey(input.key)
        ? {}
        : { oldValue: input.oldValue, newValue: input.newValue };
    this.structuredLogger.logAction({
      level: LogLevel.INFO,
      message: `Setting ${input.key} ${input.action} to version ${String(input.version)}`,
      action: TUNABLE_SETTINGS_AUDIT_ACTION,
      service: TunableSettingsAuditService.name,
      userId: input.actorUserId,
      metadata: {
        actorId: input.actorUserId,
        key: input.key,
        change: input.action,
        version: input.version,
        ...(confidential ? {} : { reason: input.reason }),
        ...values,
      },
    });
  }
}
