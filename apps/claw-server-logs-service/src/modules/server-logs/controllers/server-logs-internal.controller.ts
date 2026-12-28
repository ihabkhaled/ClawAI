import { Controller, Get, Query, UseGuards } from '@nestjs/common';

import { Public } from '../../../app/decorators/public.decorator';
import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { type LogWindowQueryDto, logWindowQuerySchema } from '../dtos/log-window-query.dto';
import { ServerLogsService } from '../services/server-logs.service';
import type { LogWindowResponse } from '../types/log-window.types';

/** Service-to-service only: nginx closes `/api/v1/internal/*`. */
@Controller('internal/server-logs')
@UseGuards(ServiceTokenGuard)
export class ServerLogsInternalController {
  constructor(private readonly serverLogsService: ServerLogsService) {}

  @Public()
  @Get('window')
  async getWindow(
    @Query(new ZodValidationPipe(logWindowQuerySchema)) query: LogWindowQueryDto,
  ): Promise<LogWindowResponse> {
    return this.serverLogsService.getWindow({
      from: new Date(query.from),
      to: new Date(query.to),
      services: query.services,
      ...(query.requestId === undefined ? {} : { requestId: query.requestId }),
    });
  }
}
