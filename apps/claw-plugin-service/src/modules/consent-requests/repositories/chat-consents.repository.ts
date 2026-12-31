import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type ChatGrantRow } from '../types/consent-request.types';
import { mapGrantRow } from '../utilities/map-consent-rows.utility';

/** "Allow for this chat" grants. Owner-scoped like everything else. */
@Injectable()
export class ChatConsentsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async exists(input: {
    userId: string;
    conversationId: string;
    targetKey: string;
    toolName: string;
    now: Date;
  }): Promise<boolean> {
    const row = await this.prisma.orm.public.PluginChatConsent.where({
      userId: input.userId,
      conversationId: input.conversationId,
      targetKey: input.targetKey,
      toolName: input.toolName,
    })
      .where((consent) => consent.expiresAt.gt(input.now))
      .select('id')
      .first();
    return row !== null;
  }

  async listActive(userId: string, now: Date, limit: number): Promise<ChatGrantRow[]> {
    const rows = await this.prisma.orm.public.PluginChatConsent.where({ userId })
      .where((consent) => consent.expiresAt.gt(now))
      .orderBy((consent) => consent.grantedAt.desc())
      .limit(limit)
      .all();
    return rows.map(mapGrantRow);
  }

  async revoke(userId: string, id: string): Promise<boolean> {
    const result = await this.prisma.orm.public.PluginChatConsent.where({
      id,
      userId,
    }).deleteAndCount();
    return result > 0;
  }
}
