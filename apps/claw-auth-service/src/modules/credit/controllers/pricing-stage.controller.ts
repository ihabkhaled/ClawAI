import { Controller, Get } from '@nestjs/common';

import { Public } from '../../../app/decorators/public.decorator';
import { PricingStageService } from '../services/pricing-stage.service';
import { type PricingStageView } from '../types/pricing-stage.types';

/** Anyone may read it: the public pricing and legal pages show the notice. A switch and two public shares, no user data. */
@Controller('credit/pricing-stage')
export class PricingStageController {
  constructor(private readonly stage: PricingStageService) {}

  @Public()
  @Get()
  read(): Promise<PricingStageView> {
    return this.stage.read();
  }
}
