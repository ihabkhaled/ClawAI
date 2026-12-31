import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { Public } from '../../../app/decorators/public.decorator';
import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { EntitlementsService } from '../../entitlements/services/entitlements.service';
import { SettledUsagePricingService } from '../../entitlements/services/settled-usage-pricing.service';
import { FileTryRefundService } from '../../entitlements/services/file-try-refund.service';
import { QuotaService } from '../services/quota.service';
import { FeatureUsageConsumptionService } from '../services/feature-usage-consumption.service';
import { UnbilledThinkingService } from '../services/unbilled-thinking.service';
import {
  ConsumeFeatureUsageDto,
  consumeFeatureUsageSchema,
  FinalizeQuotaDto,
  finalizeQuotaSchema,
  RefundFileTryDto,
  refundFileTrySchema,
  ReleaseQuotaDto,
  releaseQuotaSchema,
  RenewFeatureLeaseDto,
  renewFeatureLeaseSchema,
  ReserveFeatureUsageDto,
  reserveFeatureUsageSchema,
  ReserveQuotaDto,
  reserveQuotaSchema,
  SettleFeatureUsageDto,
  settleFeatureUsageSchema,
  UnbilledThinkingDto,
  unbilledThinkingSchema,
} from '../dto/quota.dto';
import { type FileTryRefund } from '@claw/shared-types';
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
    private readonly fileTryRefunds: FileTryRefundService,
    private readonly settledPricing: SettledUsagePricingService,
  ) {}

  @Post('reserve')
  @HttpCode(HttpStatus.OK)
  async reserve(
    @Body(new ZodValidationPipe(reserveQuotaSchema)) dto: ReserveQuotaDto,
  ): Promise<ReserveResult> {
    const { isAdmin, ...limits } = await this.entitlementsService.resolveDailyLimit(dto.userId);
    return isAdmin
      ? { ok: true, reservationId: 'admin-bypass', estimate: 0 }
      : this.quotaService.reserveForJob(dto.userId, limits, dto.estimatedTokens, dto.requestId);
  }

  /** `settled` is false when the reservation was settled before, so nothing changed. */
  @Post('finalize')
  @HttpCode(HttpStatus.OK)
  async finalize(
    @Body(new ZodValidationPipe(finalizeQuotaSchema)) dto: FinalizeQuotaDto,
  ): Promise<{ settled: boolean }> {
    const costMicroUsd = await this.settledPricing.price(dto);
    const settled = await this.quotaService.finalize({
      userId: dto.userId,
      planId: dto.planId ?? null,
      reservationId: '',
      holdId: dto.reservationId,
      estimate: dto.estimatedTokens,
      actualTotalTokens: dto.inputTokens + dto.outputTokens,
      inputTokens: dto.inputTokens,
      outputTokens: dto.outputTokens,
      cachedTokens: dto.cachedTokens,
      cacheWriteTokens: dto.cacheWriteTokens,
      reasoningTokens: dto.reasoningTokens,
      costMicroUsd: costMicroUsd ?? undefined,
      provider: dto.provider,
      model: dto.model,
      settledReservationIds: dto.settledReservationIds,
      clientKind: dto.clientKind,
      chargeId: dto.chargeId,
    });
    return { settled };
  }

  /** Thinking of a call that gave no answer: kept on record, never billed or counted (ADR-267, ADR-357). */
  @Post('unbilled-thinking')
  @HttpCode(HttpStatus.NO_CONTENT)
  async unbilledThinking(
    @Body(new ZodValidationPipe(unbilledThinkingSchema)) dto: UnbilledThinkingDto,
  ): Promise<void> {
    await this.unbilledThinkingRecords.record(dto);
  }

  @Post('release')
  @HttpCode(HttpStatus.OK)
  async release(
    @Body(new ZodValidationPipe(releaseQuotaSchema)) dto: ReleaseQuotaDto,
  ): Promise<{ settled: boolean }> {
    const { userId, estimatedTokens, reservationId } = dto;
    return {
      settled: await this.quotaService.release(userId, estimatedTokens, reservationId),
    };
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
  @HttpCode(HttpStatus.OK)
  async settleFeature(
    @Body(new ZodValidationPipe(settleFeatureUsageSchema)) dto: SettleFeatureUsageDto,
  ): Promise<{ settled: boolean }> {
    const { reservationId, outcome, ...settlement } = dto;
    return { settled: await this.featureUsage.settle(reservationId, outcome, settlement) };
  }

  /**
   * Gives back the model tokens of a file turn that ended through our fault (ADR-319). Safe to repeat: a second call
   * moves nothing and answers the same figures. `PENDING` says nothing was promised; the background job finishes it.
   */
  @Post('features/refund-try')
  @HttpCode(HttpStatus.OK)
  async refundFileTry(
    @Body(new ZodValidationPipe(refundFileTrySchema)) dto: RefundFileTryDto,
  ): Promise<FileTryRefund> {
    const { userId, ...turn } = dto;
    return this.fileTryRefunds.refundTurn(userId, turn);
  }

  /** The run under this hold is alive. False once it was settled or taken over. */
  @Post('features/renew')
  @HttpCode(HttpStatus.OK)
  async renewFeatureLease(
    @Body(new ZodValidationPipe(renewFeatureLeaseSchema)) dto: RenewFeatureLeaseDto,
  ): Promise<{ renewed: boolean }> {
    return { renewed: await this.featureUsage.renewLease(dto.reservationId, dto.leaseOwner) };
  }
}
