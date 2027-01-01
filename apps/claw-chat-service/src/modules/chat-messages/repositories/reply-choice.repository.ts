import { and } from '@prisma/orm-postgres/orm-client';
import { ParamRef } from '@prisma/orm-postgres/relational-core/ast';
import { Injectable } from '@nestjs/common';

import { takeAdvisoryLock } from '../../../common/utilities/advisory-lock.utility';
import { metadataTextIs } from '../../../common/utilities/json-path-condition.utility';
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
    return this.prisma.transaction(async (transaction) => {
      await takeAdvisoryLock(transaction, `message:${userId}`);
      const picked = await transaction.orm.public.ChatMessage.where({ id: messageId, threadId })
        .where((message) => message.thread.some({ userId }))
        .select('role', 'metadata')
        .first();
      if (picked === null) return ReplyChoiceOutcome.NOT_FOUND;
      const lane = comparisonLaneOf(picked);
      if (lane?.isCompleted !== true) return ReplyChoiceOutcome.NOT_PICKABLE;

      const lanes = await transaction.orm.public.ChatMessage.where({ threadId })
        .where(metadataTextIs(['parallelGroupId'], lane.groupId))
        .select('id', 'createdAt')
        .orderBy((message) => message.createdAt.asc())
        .all();
      const [first] = lanes;
      if (first === undefined || lanes.length < REPLY_CHOICE_MIN_LANES) {
        return ReplyChoiceOutcome.NOT_PICKABLE;
      }
      const ids = lanes.map((row) => row.id);
      const later = await transaction.orm.public.ChatMessage.where({ threadId })
        .where((message) => and(message.id.notIn(ids), message.createdAt.gt(first.createdAt)))
        .select('id')
        .first();
      if (later !== null) return ReplyChoiceOutcome.CLOSED;

      await transaction.execute(
        transaction.raw.sql`
        UPDATE "chat_messages"
        SET "metadata" = "metadata" || jsonb_build_object(
          ${REPLY_CHOICE_METADATA_KEY}::text,
          CASE WHEN "id" = ${messageId}
            THEN ${ReplyChoiceState.CHOSEN}::text ELSE ${ReplyChoiceState.NOT_CHOSEN}::text END
        )
        WHERE "id" = ANY(${ParamRef.of(ids, { codec: { codecId: 'pg/text@1', many: true } })})`
          .affectedCount()
          .build(),
      );
      return ReplyChoiceOutcome.STORED;
    });
  }
}
