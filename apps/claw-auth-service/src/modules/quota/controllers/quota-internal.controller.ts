import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { Public } from '../../../app/decorators/public.decorator';
import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { EntitlementsService } from '../../entitlements/services/entitlements.service';
import { QuotaService } from '../services/quota.service';
import { FeatureUsageConsumptionService } from '../services/feature-usage-consumption.service';
import { UnbilledThinkingService } from '../services/unbilled-thinking.service';
import {
  ConsumeFeatureUsageDto,
  consumeFeatureUsageSchema,
  FinalizeQuotaDto,
  finalizeQuotaSchema,
  ReleaseQuotaDto,
  releaseQuotaSchema,
  ReserveFeatureUsageDto,
  reserveFeatureUsageSchema,
  ReserveQuotaDto,
  reserveQuotaSchema,
  SettleFeatureUsageDto,
  settleFeatureUsageSchema,
  UnbilledThinkingDto,
  unbilledThinkingSchema,
} from '../dto/quota.dto';
import { type FeatureReservationDecision, type ReserveResult } from '../types/quota.types';

// Internal service-to-service endpoints (chat-service calls these around model
// execution). @Public because the caller holds no per-request user JWT — it
// acts on behalf of an already-authenticated user — and ServiceTokenGuard then
// requires the shared INTER_SERVICE_AUTH_TOKEN. These endpoints spend a user's
// allowance and decide whether a feature is refused, so "nginx does not route
// it" was never an authorisation (TD-035).
@Controller('internal/quota')
@Public()
@UseGuards(ServiceTokenGuard)
export class QuotaInternalController {
  constructor(
    private readonly quotaService: QuotaService,
    private readonly entitlementsService: EntitlementsService,
    private readonly featureUsage: FeatureUsageConsumptionService,
    private readonly unbilledThinkingRecords: UnbilledThinkingService,
  ) {}

  @Post('reserve')
  @HttpCode(HttpStatus.OK)
  async reserve(
    @Body(new ZodValidationPipe(reserveQuotaSchema)) dto: ReserveQuotaDto,
  ): Promise<ReserveResult> {
    const { dailyLimit, isAdmin } = await this.entitlementsService.resolveDailyLimit(dto.userId);
    return isAdmin
      ? { ok: true, reservationId: 'admin-bypass', estimate: 0 }
      : this.quotaService.reserve(dto.userId, dailyLimit, dto.estimatedTokens);
  }

  @Post('finalize')
  @HttpCode(HttpStatus.NO_CONTENT)
  async finalize(
    @Body(new ZodValidationPipe(finalizeQuotaSchema)) dto: FinalizeQuotaDto,
  ): Promise<void> {
    await this.quotaService.finalize({
      userId: dto.userId,
      planId: dto.planId ?? null,
      reservationId: '',
      estimate: dto.estimatedTokens,
      actualTotalTokens: dto.inputTokens + dto.outputTokens,
      inputTokens: dto.inputTokens,
      outputTokens: dto.outputTokens,
      provider: dto.provider,
      model: dto.model,
      settledReservationIds: dto.settledReservationIds,
      clientKind: dto.clientKind,
    });
  }

  /** Hidden thinking tokens: kept on record, never billed or counted (ADR-267). */
  @Post('unbilled-thinking')
  @HttpCode(HttpStatus.NO_CONTENT)
  async unbilledThinking(
    @Body(new ZodValidationPipe(unbilledThinkingSchema)) dto: UnbilledThinkingDto,
  ): Promise<void> {
    await this.unbilledThinkingRecords.record(dto);
  }

  @Post('release')
  @HttpCode(HttpStatus.NO_CONTENT)
  async release(
    @Body(new ZodValidationPipe(releaseQuotaSchema)) dto: ReleaseQuotaDto,
  ): Promise<void> {
    await this.quotaService.release(dto.userId, dto.estimatedTokens);
  }

  @Post('features/consume')
  @HttpCode(HttpStatus.NO_CONTENT)
  async consumeFeature(
    @Body(new ZodValidationPipe(consumeFeatureUsageSchema)) dto: ConsumeFeatureUsageDto,
  ): Promise<void> {
    await this.featureUsage.record(dto);
  }

  /** Holds a run of a metered feature before the work (F3d, ADR-110). */
  @Post('features/reserve')
  @HttpCode(HttpStatus.OK)
  async reserveFeature(
    @Body(new ZodValidationPipe(reserveFeatureUsageSchema)) dto: ReserveFeatureUsageDto,
  ): Promise<FeatureReservationDecision> {
    return this.featureUsage.reserve(dto);
  }

  @Post('features/settle')
  @HttpCode(HttpStatus.NO_CONTENT)
  async settleFeature(
    @Body(new ZodValidationPipe(settleFeatureUsageSchema)) dto: SettleFeatureUsageDto,
  ): Promise<void> {
    await this.featureUsage.settle(dto.reservationId, dto.outcome);
  }
}
