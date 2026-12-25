import { HttpStatus, Injectable, Logger } from '@nestjs/common';

import { BusinessException, EntityNotFoundException } from '../../../common/errors';
import { AuthRepository } from '../../auth/repositories/auth.repository';
import { WeightedUsageRepository } from '../../quota/repositories/weighted-usage.repository';
import { type PlatformCostDto } from '../dto/platform-cost.dto';

/**
 * Records what the platform paid for a call that took no hold, so it counts toward the plan's monthly money limit
 * in the month it happened. A record only: no credit moves and the limit never refuses it (the money is spent).
 */
@Injectable()
export class CreditPlatformCostService {
  private readonly logger = new Logger(CreditPlatformCostService.name);

  constructor(
    private readonly usage: WeightedUsageRepository,
    private readonly users: AuthRepository,
  ) {}

  async record(dto: PlatformCostDto, now: Date = new Date()): Promise<{ recorded: boolean }> {
    const occurredAt = new Date(dto.occurredAt);
    const oldest = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1);
    // A later month has not begun: its row would count against money nobody has spent yet.
    const nextMonth = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
    if (occurredAt.getTime() < oldest || occurredAt.getTime() >= nextMonth) {
      throw new BusinessException(
        'occurredAt must be in this month or the previous one',
        'PLATFORM_COST_OUT_OF_PERIOD',
        HttpStatus.BAD_REQUEST,
      );
    }
    if ((await this.users.findUserById(dto.userId)) === null) {
      throw new EntityNotFoundException('User', dto.userId);
    }
    const recorded = await this.usage.createPlatformCost({
      ...dto,
      costMicroUsd: BigInt(dto.costMicroUsd),
      occurredAt,
    });
    if (!recorded) {
      await this.assertSameCost(dto);
    }
    this.logger.debug(`record: request=${dto.requestId} recorded=${String(recorded)}`);
    return { recorded };
  }

  /** A repeat is harmless; a known request id with another user or amount is a caller fault that would lose money. */
  private async assertSameCost(dto: PlatformCostDto): Promise<void> {
    const known = await this.usage.findPlatformCost(dto.requestId);
    if (known?.userId !== dto.userId || known.actualCostMicroUsd !== BigInt(dto.costMicroUsd)) {
      this.logger.error(`record: request=${dto.requestId} is known with another user or amount`);
      throw new BusinessException(
        'This request id is already recorded with another user or amount',
        'PLATFORM_COST_CONFLICT',
        HttpStatus.CONFLICT,
      );
    }
  }
}
