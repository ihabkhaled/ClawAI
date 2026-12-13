import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { HIGHLIGHT_SOURCE_FETCH_CONFIG_ID } from '../constants/highlight-source-fetch.constants';
import type { HighlightSourceFetchConfigWrite } from '../types/highlight-source-fetch-config.types';
import type { HighlightStoredSourceFetchConfig } from '../types/highlight-source-fetch.types';
import { highlightSourceFetchStoredQuality } from '../utilities/highlight-source-fetch-stored-quality.utility';

/** The one paid-fetch settings row. The API token is only ever stored sealed. A missing row means the defaults. */
@Injectable()
export class HighlightSourceFetchConfigRepository {
  constructor(private readonly prisma: PrismaService) {}

  async find(): Promise<HighlightStoredSourceFetchConfig | null> {
    const row = await this.prisma.highlightSourceFetchConfig.findUnique({
      where: { id: HIGHLIGHT_SOURCE_FETCH_CONFIG_ID },
    });
    return row === null
      ? null
      : { ...row, quality: highlightSourceFetchStoredQuality(row.quality) };
  }

  async save(write: HighlightSourceFetchConfigWrite): Promise<HighlightStoredSourceFetchConfig> {
    const row = await this.prisma.highlightSourceFetchConfig.upsert({
      where: { id: HIGHLIGHT_SOURCE_FETCH_CONFIG_ID },
      create: { id: HIGHLIGHT_SOURCE_FETCH_CONFIG_ID, ...write },
      update: write,
    });
    return { ...row, quality: highlightSourceFetchStoredQuality(row.quality) };
  }
}
