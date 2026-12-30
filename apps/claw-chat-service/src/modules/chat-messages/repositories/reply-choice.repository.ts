import { Injectable } from '@nestjs/common';

import { Prisma } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  REPLY_CHOICE_METADATA_KEY,
  REPLY_CHOICE_MIN_LANES,
} from '../constants/reply-choice.constants';
import { ReplyChoiceOutcome } from '../enums/reply-choice-outcome.enum';
import { ReplyChoiceState } from '../enums/reply-choice-state.enum';
import type { ReplyChoiceRequest } from '../types/reply-choice.types';
import { comparisonLaneOf } from '../utilities/reply-choice.utility';

@Injectable()
export class ReplyChoiceRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Marks one lane as chosen and its siblings as not chosen, in one statement. The lock is the one every send of
   * this user takes, so a pick and the next message cannot cross: the message reads the new choice, or closes it.
   */
  async choose(request: ReplyChoiceRequest): Promise<ReplyChoiceOutcome> {
    const { userId, threadId, messageId } = request;
    return this.prisma.$transaction(async (transaction) => {
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`message:${userId}`}, 0))`;
      const picked = await transaction.chatMessage.findFirst({
        where: { id: messageId, threadId, thread: { userId } },
        select: { role: true, metadata: true },
      });
      if (picked === null) return ReplyChoiceOutcome.NOT_FOUND;
      const lane = comparisonLaneOf(picked);
      if (lane?.isCompleted !== true) return ReplyChoiceOutcome.NOT_PICKABLE;

      const lanes = await transaction.chatMessage.findMany({
        where: { threadId, metadata: { path: ['parallelGroupId'], equals: lane.groupId } },
        select: { id: true, createdAt: true },
        orderBy: { createdAt: 'asc' },
      });
      const [first] = lanes;
      if (first === undefined || lanes.length < REPLY_CHOICE_MIN_LANES) {
        return ReplyChoiceOutcome.NOT_PICKABLE;
      }
      const ids = lanes.map((row) => row.id);
      const later = await transaction.chatMessage.findFirst({
        where: { threadId, id: { notIn: ids }, createdAt: { gt: first.createdAt } },
        select: { id: true },
      });
      if (later !== null) return ReplyChoiceOutcome.CLOSED;

      await transaction.$executeRaw`
        UPDATE "chat_messages"
        SET "metadata" = "metadata" || jsonb_build_object(
          ${REPLY_CHOICE_METADATA_KEY}::text,
          CASE WHEN "id" = ${messageId}
            THEN ${ReplyChoiceState.CHOSEN}::text ELSE ${ReplyChoiceState.NOT_CHOSEN}::text END
        )
        WHERE "id" IN (${Prisma.join(ids)})`;
      return ReplyChoiceOutcome.STORED;
    });
  }
}
