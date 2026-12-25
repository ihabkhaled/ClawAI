import { Module } from '@nestjs/common';

import { TunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { PriceChangeMailer } from './adapters/price-change-mailer.adapter';
import { SubscriptionRenewalClient } from './clients/subscription-renewal.client';
import { PriceChangeNoticeController } from './controllers/price-change-notice.controller';
import { PriceChangeNoticeRepository } from './repositories/price-change-notice.repository';
import { PriceChangeNoticeService } from './services/price-change-notice.service';

@Module({
  imports: [TunableSettingsModule],
  controllers: [PriceChangeNoticeController],
  providers: [
    PriceChangeMailer,
    SubscriptionRenewalClient,
    PriceChangeNoticeRepository,
    PriceChangeNoticeService,
  ],
})
export class PriceChangeNoticeModule {}
