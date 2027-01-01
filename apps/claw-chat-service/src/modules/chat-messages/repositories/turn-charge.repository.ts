import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { TurnChargeClaim, TurnChargeClaims } from '../types/turn-charge.types';

/** The durable record of what each routed turn has been billed. The primary key settles races. */
@Injectable()
export class TurnChargeRepository implements TurnChargeClaims {
  private readonly logger = new Logger(TurnChargeRepository.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Never throws. When the claim cannot be written the call is billed as usual: charging twice would
   * then also need a restart in the same moment, while refusing would make every answer free.
   */
  async claim(charge: TurnChargeClaim): Promise<boolean> {
    try {
      const count = await this.prisma.orm.public.TurnCharge.createAndCount([charge], {
        onConflict: 'skip',
      });
      if (count === 1) {
        return true;
      }
      const owner = await this.prisma.orm.public.TurnCharge.where({
        turnKey: charge.turnKey,
        slot: charge.slot,
      })
        .select('runId')
        .first();
      return owner === null || owner.runId === charge.runId;
    } catch (error: unknown) {
      const reason = error instanceof Error ? error.name : 'unknown error';
      this.logger.error(`claim: ${charge.slot} could not be recorded - ${reason}`);
      return true;
    }
  }

  async removeOlderThan(before: Date): Promise<void> {
    await this.prisma.orm.public.TurnCharge.where((charge) =>
      charge.createdAt.lt(before),
    ).deleteAndCount();
  }
}
