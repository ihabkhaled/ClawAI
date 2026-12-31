import { Body, Controller, Post, UseGuards } from '@nestjs/common';

import { CurrentUser } from '../../../app/decorators/current-user.decorator';
import { ZeroRetentionRequested } from '../../../app/decorators/zero-retention.decorator';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { AttachmentOwnerGuard } from '../guards/attachment-owner.guard';
import type { AuthenticatedUser } from '../../../common/types';
import { type RuntimeStartDto, runtimeStartSchema } from '../dto/runtime-v2.dto';
import { RuntimeV2RunService } from '../services/runtime-v2-run.service';
import type { RuntimeV2StartAck } from '../types/runtime-v2-store.types';

@Controller('chat-messages/runtime/runs')
@UseGuards(AttachmentOwnerGuard)
export class RuntimeV2RunController {
  constructor(private readonly runs: RuntimeV2RunService) {}

  @Post()
  start(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(runtimeStartSchema)) request: RuntimeStartDto,
    @ZeroRetentionRequested() zeroRetention: boolean,
  ): Promise<RuntimeV2StartAck> {
    return this.runs.start(user.id, request, zeroRetention);
  }
}
