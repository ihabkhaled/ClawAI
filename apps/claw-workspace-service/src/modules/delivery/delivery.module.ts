import { Module } from '@nestjs/common';

import { WorkspaceTunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { WorkspaceModule } from '../workspace/workspace.module';
import { DeliveryMailAdapter } from './adapters/delivery-mail.adapter';
import { DeliveryDriveClient } from './clients/delivery-drive.client';
import { DeliveryFileClient } from './clients/delivery-file.client';
import { DeliveryController } from './controllers/delivery.controller';
import { DeliveryReceiptRepository } from './repositories/delivery-receipt.repository';
import { DeliveryRepository } from './repositories/delivery.repository';
import { DeliveryAuditService } from './services/delivery-audit.service';
import { DeliveryDriveService } from './services/delivery-drive.service';
import { DeliveryScanService } from './services/delivery-scan.service';
import { DeliveryService } from './services/delivery.service';

/** Sends a file to its own owner. The limits and switches come from the stored `delivery.*` settings. */
@Module({
  imports: [WorkspaceModule, WorkspaceTunableSettingsModule],
  controllers: [DeliveryController],
  providers: [
    DeliveryService,
    DeliveryDriveService,
    DeliveryScanService,
    DeliveryAuditService,
    DeliveryRepository,
    DeliveryReceiptRepository,
    DeliveryFileClient,
    DeliveryDriveClient,
    DeliveryMailAdapter,
  ],
})
export class DeliveryModule {}
