import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '@claw/shared-auth';

import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import type { AuthenticatedUser } from '../../../common/types/auth.types';
import { DELIVERY_THROTTLE } from '../constants/delivery.constants';
import {
  type ConfirmDeliveryDto,
  confirmDeliverySchema,
  deliveryIdSchema,
  deliveryRequestIdSchema,
  type PrepareDeliveryDto,
  prepareDeliverySchema,
} from '../dto/delivery.dto';
import { DeliveryService } from '../services/delivery.service';
import type {
  DeliveryOutcome,
  DeliveryPreview,
  DeliveryReceiptView,
} from '../types/delivery.types';

@Controller('workspace/deliveries')
export class DeliveryController {
  constructor(private readonly service: DeliveryService) {}

  @Post()
  @Throttle(DELIVERY_THROTTLE)
  async prepare(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(prepareDeliverySchema)) dto: PrepareDeliveryDto,
  ): Promise<DeliveryPreview> {
    return this.service.prepare(user, dto);
  }

  /** What became of the send this chat message asked for. */
  @Get('requests/:requestId')
  async receipt(
    @CurrentUser() user: AuthenticatedUser,
    @Param('requestId', new ZodValidationPipe(deliveryRequestIdSchema)) requestId: string,
  ): Promise<DeliveryReceiptView> {
    return this.service.receipt(user, requestId);
  }

  @Post(':id/confirm')
  @Throttle(DELIVERY_THROTTLE)
  @HttpCode(HttpStatus.OK)
  async confirm(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(deliveryIdSchema)) id: string,
    @Body(new ZodValidationPipe(confirmDeliverySchema)) _body: ConfirmDeliveryDto,
  ): Promise<DeliveryOutcome> {
    return this.service.confirm(user, id);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(deliveryIdSchema)) id: string,
  ): Promise<void> {
    await this.service.cancel(user, id);
  }
}
