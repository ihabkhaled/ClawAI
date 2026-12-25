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
  type CreditPackageView,
  type PaygFinalizeOutcome,
  type PaygReservationOutcome,
  type PaygWalletSnapshot,
} from '@claw/shared-types';

import { Public } from '../../../app/decorators/public.decorator';
import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import {
  type CreditPackageParamDto,
  creditPackageParamSchema,
  type CreditWalletParamDto,
  creditWalletParamSchema,
  type FinalizeCreditDto,
  finalizeCreditSchema,
  type ReleaseCreditDto,
  releaseCreditSchema,
  type ReserveCreditDto,
  reserveCreditSchema,
} from '../dto/credit-internal.dto';
import { type CreditDebitLookupDto, creditDebitLookupSchema } from '../dto/credit-debit-lookup.dto';
import { type CreditJobRefundDto, creditJobRefundSchema } from '../dto/credit-job-refund.dto';
import { type CreditMediaQuoteDto, creditMediaQuoteSchema } from '../dto/credit-media-quote.dto';
import {
  type MayStartDto,
  mayStartSchema,
  type PlatformCostDto,
  platformCostSchema,
} from '../dto/platform-cost.dto';
import { CreditReservationManager } from '../managers/credit-reservation.manager';
import { CreditAccountService } from '../services/credit-account.service';
import { CreditDebitLookupService } from '../services/credit-debit-lookup.service';
import { CreditJobRefundService } from '../services/credit-job-refund.service';
import { CreditMediaQuoteService } from '../services/credit-media-quote.service';
import { CreditPackageService } from '../services/credit-package.service';
import { CreditPlatformCostService } from '../services/credit-platform-cost.service';
import { CreditStartGateService } from '../services/credit-start-gate.service';
import { type CreditDebitLookupResult } from '../types/credit-debit-lookup.types';
import { type CreditJobRefundResult } from '../types/credit-job-refund.types';
import { type CreditMediaQuoteResult } from '../types/credit-media-quote.types';
import { toCreditFinalizeInput, toCreditReserveInput } from '../utilities/credit-request.utility';

/**
 * The internal routes every metered provider call goes through, and the reads beside them.
 *
 * `@Public()` removes the user-JWT requirement — the caller is a service acting
 * on a user's behalf — and `ServiceTokenGuard` then requires the shared
 * inter-service secret. Together that is service-authenticated, not
 * unauthenticated: these endpoints MOVE MONEY and deliberately do NOT inherit
 * the older `internal/quota` shape, which is `@Public()` with no guard at all.
 * Not routed through nginx.
 */
@Controller('internal/credit')
@Public()
@UseGuards(ServiceTokenGuard)
export class CreditInternalController {
  constructor(
    private readonly reservations: CreditReservationManager,
    private readonly accounts: CreditAccountService,
    private readonly packages: CreditPackageService,
    private readonly debitLookup: CreditDebitLookupService,
    private readonly jobRefunds: CreditJobRefundService,
    private readonly mediaQuotes: CreditMediaQuoteService,
    private readonly platformCosts: CreditPlatformCostService,
    private readonly startGate: CreditStartGateService,
  ) {}

  // What the platform paid for a call that took no hold. Moves no credit and is never refused for the limit.
  @Post('platform-cost')
  @HttpCode(HttpStatus.OK)
  async platformCost(
    @Body(new ZodValidationPipe(platformCostSchema)) dto: PlatformCostDto,
  ): Promise<{ recorded: boolean }> {
    return this.platformCosts.record(dto);
  }

  // Asked before work that takes no hold: 204 to go on, 402 PROVIDER_COST_BUDGET_EXCEEDED to stop.
  @Post('may-start')
  @HttpCode(HttpStatus.NO_CONTENT)
  async mayStart(@Body(new ZodValidationPipe(mayStartSchema)) dto: MayStartDto): Promise<void> {
    await this.startGate.assertMayStart(dto);
  }

  @Post('reserve')
  @HttpCode(HttpStatus.OK)
  async reserve(
    @Body(new ZodValidationPipe(reserveCreditSchema)) dto: ReserveCreditDto,
  ): Promise<PaygReservationOutcome> {
    return this.reservations.reserve(toCreditReserveInput(dto));
  }

  // 200 even for an unknown reservation (`settled: false`). The user already has
  // their answer, and a finalize failure must never surface to them as a failed
  // request. This answered 204 with no body until F108; the reply is purely
  // additive, so a caller that ignores it (including the old PaygMeter, which
  // only reads a body when the status is not 204) is unaffected. The settled
  // cost is inside it for a PAYG user only - see CreditReservationManager.finalize.
  @Post('finalize')
  @HttpCode(HttpStatus.OK)
  async finalize(
    @Body(new ZodValidationPipe(finalizeCreditSchema)) dto: FinalizeCreditDto,
  ): Promise<PaygFinalizeOutcome> {
    return this.reservations.finalize(toCreditFinalizeInput(dto));
  }

  @Post('release')
  @HttpCode(HttpStatus.NO_CONTENT)
  async release(
    @Body(new ZodValidationPipe(releaseCreditSchema)) dto: ReleaseCreditDto,
  ): Promise<void> {
    await this.reservations.release(dto.reservationId, dto.reason);
  }

  // A read for live-service: what one user's wallet paid for named holds. It moves no money and
  // answers totals only (the same debits the user's credit history already lists).
  @Post('job-debits')
  @HttpCode(HttpStatus.OK)
  async jobDebits(
    @Body(new ZodValidationPipe(creditDebitLookupSchema)) dto: CreditDebitLookupDto,
  ): Promise<CreditDebitLookupResult> {
    return this.debitLookup.debits({ ...dto, since: new Date(dto.since) });
  }

  // For live-service: a job that delivered nothing gets back what these holds cost. It can only
  // return what the user's own wallet paid under the named request ids, and each hold only once.
  @Post('job-refund')
  @HttpCode(HttpStatus.OK)
  async jobRefund(
    @Body(new ZodValidationPipe(creditJobRefundSchema)) dto: CreditJobRefundDto,
  ): Promise<CreditJobRefundResult> {
    return this.jobRefunds.refund({ ...dto, since: new Date(dto.since) });
  }

  // What counted pictures, songs and seconds of video would charge, margin included, before anything is held.
  // It moves no money. A caller shows the user the total only: never a per-item vendor price.
  @Post('media-quote')
  @HttpCode(HttpStatus.OK)
  async mediaQuote(
    @Body(new ZodValidationPipe(creditMediaQuoteSchema)) dto: CreditMediaQuoteDto,
  ): Promise<CreditMediaQuoteResult> {
    return this.mediaQuotes.quote(dto);
  }

  @Get('wallet/:userId')
  async wallet(
    @Param(new ZodValidationPipe(creditWalletParamSchema)) params: CreditWalletParamDto,
  ): Promise<PaygWalletSnapshot> {
    return this.accounts.getWallet(params.userId);
  }

  // The purchasable catalog, for payment-service to render one checkout origin.
  // Service-authenticated rather than public: the same list is already exposed
  // to a signed-in user at `GET /credit/packages`, and duplicating it without
  // the guard would give the price list a second, weaker door.
  @Get('packages')
  async listPackages(): Promise<CreditPackageView[]> {
    return this.packages.listPurchasable();
  }

  // The server-pricing chokepoint for a top-up checkout. payment-service names
  // a package id and reads the immutable priced version back from here — which
  // is why no request shape anywhere in the top-up flow carries an amount.
  @Get('packages/:id/active-version')
  async activePackageVersion(
    @Param(new ZodValidationPipe(creditPackageParamSchema)) params: CreditPackageParamDto,
  ): Promise<CreditPackageView> {
    return this.packages.requirePurchasable(params.id);
  }
}
