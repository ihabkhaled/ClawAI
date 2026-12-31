import { requireRow } from '@claw/shared-utilities';
import { Inject, Injectable } from '@nestjs/common';

import { or } from '@prisma/orm-postgres/orm-client';

import { metadataTextIs } from '../../../common/utilities/json-path-condition.utility';
import type { PrismaModels } from '../../../generated/prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { ZERO_RETENTION_REDACTED_CONTENT } from '../constants/zero-retention.constants';
import type {
  ZeroRetentionPrismaPort,
  ZeroRetentionTurnFilter,
} from '../types/zero-retention.types';
import { redactZeroRetentionMetadata } from '../utilities/zero-retention.utility';

/**
 * Strips the content out of one finished turn's messages.
 *
 * The rows themselves stay: provider, model, token counts and latency are
 * usage, not content, and the thread keeps its shape. Billing never reads
 * these rows (the chokepoint records usage to billing directly), so a purge
 * cannot move a single token of anyone's balance.
 */
@Injectable()
export class ZeroRetentionRepository {
  constructor(@Inject(PrismaService) private readonly prisma: ZeroRetentionPrismaPort) {}

  /** Redacts every message of the turn and answers how many rows it touched. */
  async redactTurn(filter: ZeroRetentionTurnFilter): Promise<number> {
    const rows = await this.turnMessages(filter).select('id', 'metadata').all();
    for (const row of rows) {
      requireRow(
        await this.prisma.orm.public.ChatMessage.where({ id: row.id }).updateFirst({
          content: ZERO_RETENTION_REDACTED_CONTENT,
          originalContent: null,
          metadata: redactZeroRetentionMetadata(row.metadata),
        }),
        'ChatMessage',
      );
    }
    return rows.length;
  }

  private turnMessages(filter: ZeroRetentionTurnFilter): PrismaModels['ChatMessage'] {
    const thread = this.prisma.orm.public.ChatMessage.where({ threadId: filter.threadId });
    // A run: the prompt, every tool record and the answer all carry its id.
    // A chat turn: the prompt, plus the answer or error row naming it as source.
    return 'runId' in filter
      ? thread.where(metadataTextIs(['runtimeV2', 'runId'], filter.runId))
      : thread.where((message, context) =>
          or(
            message.id.eq(filter.userMessageId),
            metadataTextIs(['sourceMessageId'], filter.userMessageId)(message, context),
          ),
        );
  }
}
