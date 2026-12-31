import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type TokenCallCharge } from '../../../generated/prisma';
import { type ChargeRefundResult } from '../types/file-try-refund.types';
import { sqlTimestamp } from '../../../common/utilities/sql-param.utility';

/**
 * The model calls of file tries, as the token quota counted them (ADR-319). A row is written only for a call that
 * names a charge id, in the same transaction as the daily ledger it moved, so the quota and its record cannot part.
 * A row is never deleted: a refund marks it, and the daily ledger shows the tokens given back beside what was used.
 */
@Injectable()
export class TokenCallChargeRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Every call of this user whose id begins with a prefix (one file try), refunded or not. */
  async findByPrefix(userId: string, prefix: string): Promise<TokenCallCharge[]> {
    return this.prisma.orm.public.TokenCallCharge.where({ userId })
      .where((charge) => charge.chargeId.like(`${prefix}%`))
      .orderBy((charge) => charge.createdAt.asc())
      .all();
  }

  /**
   * Marks one charge refunded and takes its tokens off the daily ledger of the day it was counted in, in one step.
   * False when it was refunded before: nothing moved. The ledger never goes below zero.
   */
  async refund(charge: TokenCallCharge, at: Date): Promise<ChargeRefundResult> {
    return this.prisma.transaction(async (transaction) => {
      const claimed = await transaction.orm.public.TokenCallCharge.where({
        id: charge.id,
        userId: charge.userId,
        refundedAt: null,
      }).updateAndCount({ refundedAt: at });
      if (claimed === 0) {
        return { refunded: false };
      }
      await transaction.execute(
        transaction.raw.sql`
        UPDATE token_usage_ledger
        SET input_tokens = GREATEST(input_tokens - ${charge.inputTokens}, 0),
            output_tokens = GREATEST(output_tokens - ${charge.outputTokens}, 0),
            total_tokens = GREATEST(total_tokens - ${charge.totalTokens}, 0),
            refunded_tokens = refunded_tokens + ${charge.totalTokens},
            updated_at = ${sqlTimestamp(at)}
        WHERE user_id = ${charge.userId} AND date = ${charge.ledgerDate}`
          .affectedCount()
          .build(),
      );
      return { refunded: true };
    });
  }
}
