import { Controller, Get, Query } from '@nestjs/common';

import { RuntimeProtocolService } from '../services/runtime-protocol.service';
import type {
  RuntimeProtocolDescriptor,
  RuntimeProtocolStartDescriptor,
} from '../types/runtime-protocol.types';

@Controller('agent/runtime')
export class RuntimeProtocolController {
  constructor(private readonly service: RuntimeProtocolService) {}

  @Get('protocol')
  getProtocol(
    @Query('include') include?: unknown,
  ): RuntimeProtocolDescriptor | RuntimeProtocolStartDescriptor {
    return this.service.getDescriptor(include);
  }
}
