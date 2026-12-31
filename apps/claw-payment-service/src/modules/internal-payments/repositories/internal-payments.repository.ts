import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { PaymentTransaction, Subscription } from '../../../generated/prisma';

@Injectable()
export class InternalPaymentsRepository {
  private readonly logger = new Logger(InternalPaymentsRepository.name);

  constructor(private readonly prisma: PrismaService) {}

  async findPaymentById(id: string): Promise<PaymentTransaction | null> {
    this.logger.debug(`findPaymentById: ${id}`);
    return this.prisma.orm.public.PaymentTransaction.where({ id }).first();
  }

  async findSubscriptionById(id: string): Promise<Subscription | null> {
    this.logger.debug(`findSubscriptionById: ${id}`);
    return this.prisma.orm.public.Subscription.where({ id }).first();
  }

  async findAuthoritativeSubscriptionForUser(userId: string): Promise<Subscription | null> {
    this.logger.debug(`findAuthoritativeSubscriptionForUser: user=${userId}`);
    const active = await this.prisma.orm.public.Subscription.where({
      uniqueActiveKey: userId,
    }).first();
    return (
      active ??
      this.prisma.orm.public.Subscription.where({ userId })
        .orderBy((subscription) => subscription.updatedAt.desc())
        .first()
    );
  }
}
