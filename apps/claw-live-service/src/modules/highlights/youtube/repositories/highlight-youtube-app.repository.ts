import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { HIGHLIGHT_YOUTUBE_APP_ID } from '../constants/highlight-youtube.constants';
import type {
  HighlightStoredYoutubeApp,
  HighlightYoutubeAppWrite,
} from '../types/highlight-youtube-account.types';

/** The one Google OAuth app row. The secret is only ever stored sealed. */
@Injectable()
export class HighlightYoutubeAppRepository {
  constructor(private readonly prisma: PrismaService) {}

  find(): Promise<HighlightStoredYoutubeApp | null> {
    return this.prisma.orm.public.HighlightYoutubeAppConfig.where({
      id: HIGHLIGHT_YOUTUBE_APP_ID,
    }).first();
  }

  save(write: HighlightYoutubeAppWrite): Promise<HighlightStoredYoutubeApp> {
    return this.prisma.orm.public.HighlightYoutubeAppConfig.upsert({
      create: { id: HIGHLIGHT_YOUTUBE_APP_ID, ...write },
      update: write,
      conflictOn: ['id'],
    });
  }
}
