import { researchSettingsRegistry } from '../../tunable-settings/settings/research.settings';
import { readResearchSetting } from '../../tunable-settings/utilities/research-tunables.utility';
import { FreeSourceId } from '../enums/free-source-id.enum';
import type { CachedSettingsReader } from '@claw/shared-settings';
import type { FreeDiscoveryTunables } from '../types/free-discovery.types';

/**
 * Every free-source number of one slice, read once. With no reader or a reader that throws, the registry defaults are
 * served: a job never fails because the settings table blinked.
 */
export function readFreeDiscoveryTunables(reader?: CachedSettingsReader): FreeDiscoveryTunables {
  const { settings } = researchSettingsRegistry;
  return {
    enabled: {
      [FreeSourceId.GDELT]: readResearchSetting(reader, settings.gdeltEnabled),
      [FreeSourceId.MARGINALIA]: readResearchSetting(reader, settings.marginaliaEnabled),
      [FreeSourceId.COMMON_CRAWL]: readResearchSetting(reader, settings.commonCrawlEnabled),
      [FreeSourceId.WAYBACK]: readResearchSetting(reader, settings.waybackEnabled),
    },
    minIntervalMs: {
      [FreeSourceId.GDELT]: readResearchSetting(reader, settings.gdeltMinIntervalMs),
      [FreeSourceId.MARGINALIA]: readResearchSetting(reader, settings.marginaliaMinIntervalMs),
      [FreeSourceId.COMMON_CRAWL]: readResearchSetting(reader, settings.commonCrawlMinIntervalMs),
      [FreeSourceId.WAYBACK]: readResearchSetting(reader, settings.waybackMinIntervalMs),
    },
    queriesPerSlice: readResearchSetting(reader, settings.queriesPerSlice),
    resultsPerCall: readResearchSetting(reader, settings.resultsPerCall),
    seedHosts: readResearchSetting(reader, settings.seedHosts),
    maxReplyBytes: readResearchSetting(reader, settings.maxReplyBytes),
    callTimeoutMs: readResearchSetting(reader, settings.callTimeoutMs),
    gdeltLookbackDays: readResearchSetting(reader, settings.gdeltLookbackDays),
    rateLimitBackoffMs: readResearchSetting(reader, settings.rateLimitBackoffMs),
  };
}
