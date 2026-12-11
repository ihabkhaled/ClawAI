import { Controller, Get, Query, UseGuards } from '@nestjs/common';

import { Public } from '../../../app/decorators/public.decorator';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import {
  type SecurityActivityQueryDto,
  securityActivityQuerySchema,
} from '../dto/security-activity-query.dto';
import { SecurityActivityService } from '../services/security-activity.service';
import type { SecurityActivityPage } from '../types/security-activity.types';

// The security watchdog's read of sign-ins and session refreshes (ADR-283). @Public for the JWT
// guard, then ServiceTokenGuard requires INTER_SERVICE_AUTH_TOKEN. nginx does not proxy
// /api/v1/internal/*.
@Controller('internal/security-activity')
@Public()
@UseGuards(ServiceTokenGuard)
export class SecurityActivityInternalController {
  constructor(private readonly activity: SecurityActivityService) {}

  @Get()
  read(
    @Query(new ZodValidationPipe(securityActivityQuerySchema)) query: SecurityActivityQueryDto,
  ): Promise<SecurityActivityPage> {
    return this.activity.read(query.after);
  }
}
