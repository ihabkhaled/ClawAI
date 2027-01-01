import { Injectable } from '@nestjs/common';

import type {
  HighlightTiktokAppConfig,
  HighlightTiktokAppConfigCreateInput,
} from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { HIGHLIGHT_TIKTOK_APP_ID } from '../constants/highlight-tiktok.constants';

/** The one TikTok app row. The secret is only ever stored sealed. */
@Injectable()
export class HighlightTiktokAppRepository {
  constructor(private readonly prisma: PrismaService) {}

  find(): Promise<HighlightTiktokAppConfig | null> {
    return this.prisma.orm.public.HighlightTiktokAppConfig.where({
      id: HIGHLIGHT_TIKTOK_APP_ID,
    }).first();
  }

  save(write: Omit<HighlightTiktokAppConfigCreateInput, 'id'>): Promise<HighlightTiktokAppConfig> {
    return this.prisma.orm.public.HighlightTiktokAppConfig.upsert({
      create: { id: HIGHLIGHT_TIKTOK_APP_ID, ...write },
      update: write,
      conflictOn: ['id'],
    });
  }

  /** Switches the audit claim off. True when it was on. */
  async clearAudited(): Promise<boolean> {
    const count = await this.prisma.orm.public.HighlightTiktokAppConfig.where({
      id: HIGHLIGHT_TIKTOK_APP_ID,
      audited: true,
    }).updateAndCount({ audited: false });
    return count > 0;
  }
}
