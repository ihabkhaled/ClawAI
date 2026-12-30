import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  type DeepResearchAdmissionResult,
  type DeepResearchAllowanceSnapshot,
  type DeepResearchMoneyView,
  type DeepResearchQuoteAnswer,
} from '@claw/shared-types';

import { Public } from '../../../app/decorators/public.decorator';
import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import {
  type DeepResearchAdmitDto,
  deepResearchAdmitSchema,
  type DeepResearchAllowanceParamDto,
  deepResearchAllowanceParamSchema,
  type DeepResearchMoneyDto,
  deepResearchMoneySchema,
  type DeepResearchQuoteDto,
  deepResearchQuoteSchema,
  type DeepResearchSettleDto,
  deepResearchSettleSchema,
} from '../dto/deep-research-allowance.dto';
import { DeepResearchAllowanceService } from '../services/deep-research-allowance.service';
import { type DeepResearchSettleResult } from '../types/deep-research-allowance.types';

/**
 * research-service decides here whether a Deep research job may start and what pays for it. @Public
 * because the caller holds no user JWT; ServiceTokenGuard then requires the shared service token.
 * These routes spend a user's monthly count and credit, so "nginx does not route it" is no authorisation.
 */
@Controller('internal/deep-research')
@Public()
@UseGuards(ServiceTokenGuard)
export class DeepResearchInternalController {
  constructor(private readonly allowance: DeepResearchAllowanceService) {}

  @Post('admit')
  @HttpCode(HttpStatus.OK)
  async admit(
    @Body(new ZodValidationPipe(deepResearchAdmitSchema)) dto: DeepResearchAdmitDto,
  ): Promise<DeepResearchAdmissionResult> {
    return this.allowance.admit(dto);
  }

  @Post('settle')
  @HttpCode(HttpStatus.OK)
  async settle(
    @Body(new ZodValidationPipe(deepResearchSettleSchema)) dto: DeepResearchSettleDto,
  ): Promise<DeepResearchSettleResult> {
    return this.allowance.settle(dto);
  }

  /** What a start would offer this person: options on sale and the limits they can accept. Reads only. */
  @Post('quote')
  @HttpCode(HttpStatus.OK)
  async quote(
    @Body(new ZodValidationPipe(deepResearchQuoteSchema)) dto: DeepResearchQuoteDto,
  ): Promise<DeepResearchQuoteAnswer> {
    return this.allowance.quote(dto);
  }

  /** The money of one job as its owner sees it. Reads only; research-service has checked who owns the job. */
  @Post('money')
  @HttpCode(HttpStatus.OK)
  async money(
    @Body(new ZodValidationPipe(deepResearchMoneySchema)) dto: DeepResearchMoneyDto,
  ): Promise<{ money: DeepResearchMoneyView | null }> {
    return { money: await this.allowance.moneyView(dto) };
  }

  @Get('allowance/:userId')
  async snapshot(
    @Param(new ZodValidationPipe(deepResearchAllowanceParamSchema))
    params: DeepResearchAllowanceParamDto,
  ): Promise<DeepResearchAllowanceSnapshot> {
    return this.allowance.snapshot(params.userId);
  }
}
