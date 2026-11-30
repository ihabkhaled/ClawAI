import { Module } from '@nestjs/common';
import { EntitlementsAdapter } from '@claw/shared-entitlements';

import { AppConfig } from '../../app/config/app.config';
import { LIVE_ENTITLEMENTS_ADAPTER } from './constants/live-access.constants';
import { LiveConfigController } from './controllers/live-config.controller';
import { LiveEntitlementsManager } from './managers/live-entitlements.manager';
import { LiveAccessService } from './services/live-access.service';

/**
 * Who may use Live & Videos, and the plan billing prices it under: one entitlements client and one
 * cache for both, and `GET /live/config`.
 */
@Module({
  controllers: [LiveConfigController],
  providers: [
    {
      provide: LIVE_ENTITLEMENTS_ADAPTER,
      useFactory: (): EntitlementsAdapter =>
        new EntitlementsAdapter({
          authServiceUrl: AppConfig.get().AUTH_SERVICE_URL,
          serviceToken: AppConfig.get().INTER_SERVICE_AUTH_TOKEN,
        }),
    },
    LiveEntitlementsManager,
    LiveAccessService,
  ],
  exports: [LiveEntitlementsManager, LiveAccessService],
})
export class AccessModule {}
