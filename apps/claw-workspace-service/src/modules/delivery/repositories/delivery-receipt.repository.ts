import { Injectable } from '@nestjs/common';

import { type FileDeliveryReceipt, FileDeliveryState } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { DELIVERY_IN_FLIGHT_MS } from '../constants/delivery.constants';
import type { PendingDelivery } from '../types/delivery.types';

/** What became of each "send me this file" of the chat. The unique key lets one confirm send. */
@Injectable()
export class DeliveryReceiptRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** A send whose server died cannot be told apart from one that arrived, so it reads UNCERTAIN. */
  async find(userId: string, requestId: string): Promise<FileDeliveryReceipt | null> {
    const row = await this.prisma.orm.public.FileDeliveryReceipt.where({
      userId,
      requestId,
    }).first();
    const isLost =
      row?.state === FileDeliveryState.SENDING &&
      row.updatedAt.getTime() + DELIVERY_IN_FLIGHT_MS < Date.now();
    return isLost ? { ...row, state: FileDeliveryState.UNCERTAIN } : row;
  }

  /**
   * Null when this confirm may send. Otherwise the row that stops it. An uncertain send is repeated
   * only by a question asked after it: the user was told it may have arrived.
   */
  async claim(
    userId: string,
    requestId: string,
    pending: PendingDelivery,
  ): Promise<FileDeliveryReceipt | null> {
    const { channel, connectorName, preparedAt } = pending;
    const created = await this.prisma.orm.public.FileDeliveryReceipt.createAndCount(
      [{ userId, requestId, channel, connectorName, state: FileDeliveryState.SENDING }],
      { onConflict: 'skip' },
    );
    if (created === 1) {
      return null;
    }
    const row = await this.find(userId, requestId);
    if (row === null) {
      // It failed and was given back in this very moment.
      return this.claim(userId, requestId, pending);
    }
    if (row.state !== FileDeliveryState.UNCERTAIN || row.updatedAt.getTime() >= preparedAt) {
      return row;
    }
    const count = await this.prisma.orm.public.FileDeliveryReceipt.where({
      id: row.id,
      updatedAt: row.updatedAt,
    }).updateAndCount({ state: FileDeliveryState.SENDING, channel, connectorName });
    return count === 1 ? null : row;
  }

  async finish(
    userId: string,
    requestId: string,
    state: FileDeliveryState,
    url: string | null = null,
  ): Promise<void> {
    await this.prisma.orm.public.FileDeliveryReceipt.where({ userId, requestId }).updateAndCount({
      state,
      url,
    });
  }

  /** Nothing left the server: the request is open again. */
  async release(userId: string, requestId: string): Promise<void> {
    await this.prisma.orm.public.FileDeliveryReceipt.where({ userId, requestId }).deleteAndCount();
  }
}
