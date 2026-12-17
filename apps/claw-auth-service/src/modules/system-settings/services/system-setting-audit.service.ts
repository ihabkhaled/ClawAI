import { Injectable } from '@nestjs/common';
import { RabbitMQService, StructuredLogger } from '@claw/shared-rabbitmq';
import { EventPattern, LogLevel } from '@claw/shared-types';

import {
  SECURITY_SETTING_PREFIX,
  SYSTEM_SETTING_AUDIT_ACTION,
  SYSTEM_SETTING_AUDIT_SERVICE_NAME,
} from '../constants/system-setting.constants';

/**
 * The audit line of every write to a platform setting (action `system-setting.changed`, server-logs pipeline): who,
 * which key and, for a plain setting such as `deep_research.public`, the new value. A `security.*` setting holds keys
 * and secrets, so its value is never written. A failure to send the line never fails the change.
 */
@Injectable()
export class SystemSettingAuditService {
  private readonly structuredLogger: StructuredLogger;

  constructor(rabbitMQService: RabbitMQService) {
    this.structuredLogger = new StructuredLogger(
      rabbitMQService,
      SYSTEM_SETTING_AUDIT_SERVICE_NAME,
      EventPattern.LOG_SERVER,
      SystemSettingAuditService.name,
    );
  }

  recordChange(actorUserId: string, key: string, value: string): void {
    const shown = key.startsWith(SECURITY_SETTING_PREFIX) ? {} : { newValue: value };
    this.structuredLogger.logAction({
      level: LogLevel.INFO,
      message: `System setting ${key} changed`,
      action: SYSTEM_SETTING_AUDIT_ACTION,
      service: SystemSettingAuditService.name,
      userId: actorUserId,
      metadata: { actorId: actorUserId, key, ...shown },
    });
  }
}
