import { Injectable, Logger } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { deepReportSettings } from '../../tunable-settings/settings/deep-report.settings';
import {
  DEEP_TRANSLATION_CACHE_PREFIX,
  DEEP_TRANSLATION_CACHE_TIMEOUT_MS,
} from '../constants/deep-report.constants';

/**
 * Finished translations in Redis, in front of the table that keeps them. A finished text of one version never
 * changes, so nothing needs invalidating; the caller checks who may read before asking. Redis down = a miss.
 */
@Injectable()
export class DeepReportTranslationCache {
  private readonly logger = new Logger(DeepReportTranslationCache.name);

  constructor(
    private readonly redis: RedisService,
    private readonly reader: CachedSettingsReader,
  ) {}

  async read(jobId: string, revision: number, locale: string): Promise<string | null> {
    try {
      return await this.redis.getBounded(
        this.keyOf(jobId, revision, locale),
        DEEP_TRANSLATION_CACHE_TIMEOUT_MS,
      );
    } catch (error) {
      this.logger.warn(`translation cache read failed: ${describeErrorForLog(error)}`);
      return null;
    }
  }

  async write(jobId: string, revision: number, locale: string, markdown: string): Promise<void> {
    try {
      await this.redis.setBounded(
        this.keyOf(jobId, revision, locale),
        markdown,
        this.reader.get(deepReportSettings.translationCacheSeconds),
        DEEP_TRANSLATION_CACHE_TIMEOUT_MS,
      );
    } catch (error) {
      this.logger.warn(`translation cache write failed: ${describeErrorForLog(error)}`);
    }
  }

  private keyOf(jobId: string, revision: number, locale: string): string {
    return `${DEEP_TRANSLATION_CACHE_PREFIX}:${jobId}:${String(revision)}:${locale}`;
  }
}
