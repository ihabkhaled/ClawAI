import { Injectable } from '@nestjs/common';

import type { HighlightTiktokAppConfig, Prisma } from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { HIGHLIGHT_TIKTOK_APP_ID } from '../constants/highlight-tiktok.constants';

/** The one TikTok app row. The secret is only ever stored sealed. */
@Injectable()
export class HighlightTiktokAppRepository {
  constructor(private readonly prisma: PrismaService) {}

  find(): Promise<HighlightTiktokAppConfig | null> {
    return this.prisma.highlightTiktokAppConfig.findUnique({
      where: { id: HIGHLIGHT_TIKTOK_APP_ID },
    });
  }

  save(
    write: Omit<Prisma.HighlightTiktokAppConfigCreateInput, 'id'>,
  ): Promise<HighlightTiktokAppConfig> {
    return this.prisma.highlightTiktokAppConfig.upsert({
      where: { id: HIGHLIGHT_TIKTOK_APP_ID },
      create: { id: HIGHLIGHT_TIKTOK_APP_ID, ...write },
      update: write,
    });
  }

  /** Switches the audit claim off. True when it was on. */
  async clearAudited(): Promise<boolean> {
    const { count } = await this.prisma.highlightTiktokAppConfig.updateMany({
      where: { id: HIGHLIGHT_TIKTOK_APP_ID, audited: true },
      data: { audited: false },
    });
    return count > 0;
  }
}
