import { Body, Controller, HttpCode, HttpStatus, Param, Post, UseGuards } from '@nestjs/common';
import { Public } from '@claw/shared-auth';

import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { INCIDENT_FIX_RUNNER_ROUTE } from '../../incidents/constants/incident-routes.constants';
import {
  type FixClaimDto,
  fixClaimSchema,
  type FixHeartbeatDto,
  fixHeartbeatSchema,
  fixRequestIdParamSchema,
  type FixResultDto,
  fixResultSchema,
} from '../../incidents/dto/incident-fix.dto';
import type {
  FixClaimView,
  FixHeartbeatView,
  FixResultView,
} from '../../incidents/types/incident-fix.types';
import { HealRunnerTokenGuard } from '../guards/heal-runner-token.guard';
import { FixRunnerService } from '../services/fix-runner.service';

/** `@Public` skips the user-session guards only; `HealRunnerTokenGuard` is the sign-in of these routes. */
@Controller(INCIDENT_FIX_RUNNER_ROUTE)
@Public()
@UseGuards(HealRunnerTokenGuard)
export class HealRunnerController {
  constructor(private readonly fixes: FixRunnerService) {}

  @Post('claim')
  @HttpCode(HttpStatus.OK)
  claim(@Body(new ZodValidationPipe(fixClaimSchema)) body: FixClaimDto): Promise<FixClaimView> {
    return this.fixes.claim(body.runnerId);
  }

  @Post(':id/heartbeat')
  @HttpCode(HttpStatus.OK)
  heartbeat(
    @Param('id', new ZodValidationPipe(fixRequestIdParamSchema)) id: string,
    @Body(new ZodValidationPipe(fixHeartbeatSchema)) body: FixHeartbeatDto,
  ): Promise<FixHeartbeatView> {
    return this.fixes.heartbeat(id, body.claimToken);
  }

  @Post(':id/result')
  @HttpCode(HttpStatus.OK)
  submitResult(
    @Param('id', new ZodValidationPipe(fixRequestIdParamSchema)) id: string,
    @Body(new ZodValidationPipe(fixResultSchema)) body: FixResultDto,
  ): Promise<FixResultView> {
    return this.fixes.submitResult(id, body);
  }
}
