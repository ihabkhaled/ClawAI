import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { ANSWER_PICTURES_METADATA_KEY as KEY } from '../constants/answer-pictures.constants';
import { AnswerPicturesState } from '../enums/answer-pictures-state.enum';
import type { StoredAnswerPictures } from '../types/answer-pictures.types';

@Injectable()
export class AnswerPicturesRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * True for exactly one caller, whatever the number of tabs and replicas. A run older than `staleBeforeMs`
   * died with its process and may be taken over.
   */
  async claim(
    messageId: string,
    token: string,
    startedAtMs: number,
    staleBeforeMs: number,
  ): Promise<boolean> {
    const working: StoredAnswerPictures = {
      state: AnswerPicturesState.WORKING,
      token,
      startedAtMs,
    };
    const claimed = await this.prisma.execute(
      this.prisma.raw.sql`
      UPDATE "chat_messages"
      SET "metadata" = "metadata" || jsonb_build_object(${KEY}::text, ${JSON.stringify(working)}::jsonb)
      WHERE "id" = ${messageId}
        AND jsonb_typeof("metadata") = 'object'
        AND (
          NOT jsonb_exists("metadata", ${KEY}::text)
          OR (
            "metadata" -> ${KEY}::text ->> 'state' = ${AnswerPicturesState.WORKING}::text
            AND ("metadata" -> ${KEY}::text ->> 'startedAtMs')::bigint < ${staleBeforeMs}::bigint
          )
        )`
        .affectedCount()
        .build(),
    );
    return claimed.affectedRows === 1;
  }

  /**
   * Writes the result of the run that holds `token`; false when another run took over or the message is gone.
   * A claim that something else wiped from the metadata still ends here, so the answer is not paid for twice.
   */
  async finish(messageId: string, token: string, result: StoredAnswerPictures): Promise<boolean> {
    const written = await this.prisma.execute(
      this.prisma.raw.sql`
      UPDATE "chat_messages"
      SET "metadata" = "metadata" || jsonb_build_object(${KEY}::text, ${JSON.stringify(result)}::jsonb)
      WHERE "id" = ${messageId}
        AND jsonb_typeof("metadata") = 'object'
        AND (
          NOT jsonb_exists("metadata", ${KEY}::text)
          OR "metadata" -> ${KEY}::text ->> 'token' = ${token}
        )`
        .affectedCount()
        .build(),
    );
    return written.affectedRows === 1;
  }
}
