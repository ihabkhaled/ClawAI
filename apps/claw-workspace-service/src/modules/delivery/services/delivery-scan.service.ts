import { HttpStatus, Injectable } from '@nestjs/common';

import { FileScanVerdict } from '../../../common/enums/file-scan-verdict.enum';
import { scanOutboundBytes } from '../../../common/utilities/outbound-upload-scan.utility';
import { DeliveryErrorCode } from '../enums/delivery-error-code.enum';
import type { DeliveryFile } from '../types/delivery.types';
import { deliveryError } from '../utilities/delivery-error.utility';

/** The one scan site of delivery: the exact bytes and name about to leave, fail closed (rules/73). */
@Injectable()
export class DeliveryScanService {
  async assertClean(file: DeliveryFile): Promise<void> {
    const verdict = await scanOutboundBytes(file);
    if (verdict === FileScanVerdict.CLEAN) return;
    throw verdict === FileScanVerdict.REJECTED
      ? deliveryError(DeliveryErrorCode.SCAN_REFUSED, HttpStatus.UNPROCESSABLE_ENTITY)
      : deliveryError(DeliveryErrorCode.SCANNER_UNAVAILABLE, HttpStatus.SERVICE_UNAVAILABLE);
  }
}
