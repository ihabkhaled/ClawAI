import { and, or } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';
import { BillingGateway, CheckoutSessionStatus } from '@claw/shared-types';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  type CheckoutSession,
  type CheckoutSessionCreateInput,
  CheckoutSessionPurpose,
} from '../../../generated/prisma';
import { type PrismaModels } from '../../../generated/prisma/client';
import { CHECKOUT_CAPTURING_STATUS } from '../../checkout/constants/checkout.constants';

@Injectable()
export class CheckoutSessionRepository {
  constructor(private readonly prisma: PrismaService) {}

  // Another path (webhook, browser return, reconciliation) can finish a session between a read and a
  // write. No status write may take a session out of COMPLETED: that would refund a bought plan.
  private openSession(id: string): ReturnType<PrismaModels['CheckoutSession']['where']> {
    return this.prisma.orm.public.CheckoutSession.where({ id }).where((session) =>
      session.status.neq(CheckoutSessionStatus.COMPLETED),
    );
  }

  async create(data: CheckoutSessionCreateInput): Promise<CheckoutSession> {
    return this.prisma.orm.public.CheckoutSession.create(data);
  }

  async findById(id: string): Promise<CheckoutSession | null> {
    return this.prisma.orm.public.CheckoutSession.where({ id }).first();
  }

  /**
   * The session a gateway order belongs to.
   *
   * Paymob's card-token callback names only its own order id, so this is how a
   * saved card is attributed to a user: the order is one WE created and bound to a
   * session, and the session knows whose it is. Resolving the user from our own
   * records rather than from anything in the callback body means a forged payload
   * cannot attach a card to someone else's account.
   *
   * Newest first: a provider order id should be unique, but ordering makes the
   * result deterministic if a gateway ever reuses one.
   */
  async findByProviderOrderId(
    gateway: string,
    providerOrderId: string,
  ): Promise<CheckoutSession | null> {
    return this.prisma.orm.public.CheckoutSession.where({ gateway, providerOrderId })
      .orderBy((session) => session.createdAt.desc())
      .first();
  }

  // Idempotency is scoped per user AND key, so one user's key can never collide
  // with another's, and a replayed request returns the original session instead
  // of creating a second payable order.
  async findByIdempotencyKey(
    userId: string,
    idempotencyKey: string,
  ): Promise<CheckoutSession | null> {
    return this.prisma.orm.public.CheckoutSession.where({ userId, idempotencyKey }).first();
  }

  async markStatus(
    id: string,
    status: CheckoutSessionStatus | typeof CHECKOUT_CAPTURING_STATUS,
    completedAt: Date | null = null,
  ): Promise<void> {
    await this.openSession(id).updateAndCount({ status, completedAt });
  }

  async markVerified(id: string, providerOrderId: string): Promise<void> {
    await this.openSession(id).updateAndCount({
      status: CheckoutSessionStatus.COMPLETED,
      providerOrderId,
      verifiedAt: new Date(),
      completedAt: new Date(),
    });
  }

  // Stable machine code only — never a provider error body, which can carry
  // payer details.
  async markFailed(id: string, failureCode: string): Promise<void> {
    await this.openSession(id).updateAndCount({
      status: CheckoutSessionStatus.FAILED,
      failureCode,
    });
  }

  async attachProviderOrder(
    id: string,
    providerOrderId: string,
    hostedUrl: string | null,
  ): Promise<void> {
    await this.openSession(id).updateAndCount({
      providerOrderId,
      hostedCheckoutUrl: hostedUrl,
      status: CheckoutSessionStatus.AWAITING_PAYMENT,
    });
  }

  async claimForCapture(userId: string, id: string, providerOrderId: string): Promise<boolean> {
    const claimed = await this.prisma.orm.public.CheckoutSession.where({
      id,
      userId,
      gateway: BillingGateway.PAYPAL,
      providerOrderId,
      status: CheckoutSessionStatus.AWAITING_PAYMENT,
    }).updateAndCount({ status: CHECKOUT_CAPTURING_STATUS });
    return claimed === 1;
  }

  async markPaymentMethodSetupCompleted(id: string): Promise<void> {
    await this.openSession(id).updateAndCount({
      status: CheckoutSessionStatus.COMPLETED,
      verifiedAt: new Date(),
      completedAt: new Date(),
    });
  }

  // Sessions that never completed and are past expiry. Reconciliation reads
  // these back FROM THE GATEWAY rather than assuming they failed — a payment
  // may well have succeeded while our callback was lost.
  async listExpiredPending(nowMs: number, limit: number): Promise<CheckoutSession[]> {
    return this.prisma.orm.public.CheckoutSession.where((session) =>
      and(
        session.purpose.neq(CheckoutSessionPurpose.PAYMENT_METHOD_SETUP),
        session.status.in([
          CheckoutSessionStatus.CREATED,
          CheckoutSessionStatus.AWAITING_PAYMENT,
          CHECKOUT_CAPTURING_STATUS,
          CheckoutSessionStatus.VERIFIED,
          CheckoutSessionStatus.FAILED,
        ]),
        or(
          session.status.neq(CheckoutSessionStatus.FAILED),
          session.failureCode.eq('PAYMENT_NOT_VERIFIED'),
        ),
        session.expiresAt.lt(new Date(nowMs)),
      ),
    )
      .orderBy((session) => session.updatedAt.asc())
      .limit(limit)
      .all();
  }

  // Puts a session that could not be repaired at the back of the queue, so it cannot starve others.
  async touch(id: string): Promise<void> {
    await this.prisma.orm.public.CheckoutSession.where({ id }).updateAndCount({
      updatedAt: new Date(),
    });
  }

  async countExpiredPending(nowMs: number): Promise<number> {
    return this.prisma.orm.public.CheckoutSession.where((session) =>
      and(
        session.purpose.neq(CheckoutSessionPurpose.PAYMENT_METHOD_SETUP),
        session.status.in([
          CheckoutSessionStatus.CREATED,
          CheckoutSessionStatus.AWAITING_PAYMENT,
          CHECKOUT_CAPTURING_STATUS,
          CheckoutSessionStatus.VERIFIED,
          CheckoutSessionStatus.FAILED,
        ]),
        or(
          session.status.neq(CheckoutSessionStatus.FAILED),
          session.failureCode.eq('PAYMENT_NOT_VERIFIED'),
        ),
        session.expiresAt.lt(new Date(nowMs)),
      ),
    )
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }
}
