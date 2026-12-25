import { Controller, Get } from '@nestjs/common';

import { Public } from '../../../app/decorators/public.decorator';
import { CreditNoticeService } from '../services/credit-notice.service';
import { type CreditNoticeView } from '../types/credit-notice.types';

/** Anyone may read it: the pricing page shows it to visitors. Two public facts, no user data. */
@Controller('credit/notice')
export class CreditNoticeController {
  constructor(private readonly notice: CreditNoticeService) {}

  @Public()
  @Get()
  async read(): Promise<CreditNoticeView> {
    return this.notice.read();
  }
}
