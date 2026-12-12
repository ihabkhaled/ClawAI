import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { TunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { WebPushAdapter } from './adapters/web-push.adapter';
import { NotificationsController } from './controllers/notifications.controller';
import { UserNotificationRequestedConsumer } from './consumers/user-notification-requested.consumer';
import { UserNotificationsRepository } from './repositories/user-notifications.repository';
import { NotificationsService } from './services/notifications.service';

/**
 * In-app and email notifications. AuthModule is imported only for the email adapter it already
 * exports: sending mail stays in one place, in the person's own language.
 */
@Module({
  imports: [AuthModule, TunableSettingsModule],
  controllers: [NotificationsController],
  providers: [
    NotificationsService,
    WebPushAdapter,
    UserNotificationsRepository,
    UserNotificationRequestedConsumer,
  ],
  exports: [NotificationsService],
})
export class NotificationsModule {}
