import { Inject, Injectable } from '@nestjs/common';
import { RabbitMQService, StructuredLogger } from '@claw/shared-rabbitmq';
import { EventPattern, LogLevel } from '@claw/shared-types';

import { TUNABLE_SETTINGS_AUDIT_LOG_CONTEXT } from '../constants/tunable-settings.constants';
import { TUNABLE_SETTINGS_OPTIONS } from '../constants/tunable-settings-tokens.constants';
import type {
  TunableSettingsAuditLine,
  TunableSettingsAuditPublisher,
  TunableSettingsModuleOptions,
} from '../types/tunable-settings-module.types';

/**
 * The default audit sink: the structured log of the service, which ships to the server-logs pipeline
 * (audit-service and the log store) over RabbitMQ. A failure to send is the logger's to swallow; it never
 * fails the change.
 */
@Injectable()
export class TunableSettingsRabbitAuditPublisher implements TunableSettingsAuditPublisher {
  private readonly structuredLogger: StructuredLogger;

  constructor(
    @Inject(RabbitMQService) rabbitMQService: RabbitMQService,
    @Inject(TUNABLE_SETTINGS_OPTIONS) options: TunableSettingsModuleOptions,
  ) {
    this.structuredLogger = new StructuredLogger(
      rabbitMQService,
      options.audit.serviceName,
      EventPattern.LOG_SERVER,
      TUNABLE_SETTINGS_AUDIT_LOG_CONTEXT,
    );
  }

  publish(entry: TunableSettingsAuditLine): void {
    this.structuredLogger.logAction({
      level: LogLevel.INFO,
      message: entry.message,
      action: entry.action,
      service: TUNABLE_SETTINGS_AUDIT_LOG_CONTEXT,
      userId: entry.actorUserId,
      metadata: entry.metadata,
    });
  }
}
