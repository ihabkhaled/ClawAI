import { researchSettingsRegistry } from '../../tunable-settings/settings/research.settings';
import { readResearchSetting } from '../../tunable-settings/utilities/research-tunables.utility';
import type { CachedSettingsReader } from '@claw/shared-settings';
import type { DeepDiscoveryTunables } from '../types/deep-discovery.types';

const { settings } = researchSettingsRegistry;

/**
 * Every discovery number of one slice, read once so a slice never sees two values of one key. With no reader (a
 * hand-built service in a test) or a reader that throws, the registry defaults are served: a job never fails
 * because the settings table blinked.
 */
export function readDeepDiscoveryTunables(reader?: CachedSettingsReader): DeepDiscoveryTunables {
  return {
    adaptiveRoutingEnabled: readResearchSetting(reader, settings.adaptiveRoutingEnabled),
    routingSampleQueries: readResearchSetting(reader, settings.routingSampleQueries),
    routingEnginesPerQuery: readResearchSetting(reader, settings.routingEnginesPerQuery),
    maxQueriesWithoutNewSite: readResearchSetting(reader, settings.maxQueriesWithoutNewSite),
    pagesPerQuery: readResearchSetting(reader, settings.pagesPerQuery),
    resultsPerPage: readResearchSetting(reader, settings.resultsPerPage),
    rateLimitBackoffMs: readResearchSetting(reader, settings.rateLimitBackoffMs),
    maxPagesPerSite: readResearchSetting(reader, settings.maxPagesPerSite),
    maxSourceTypeSharePercent: readResearchSetting(reader, settings.maxSourceTypeSharePercent),
    maxLanguageSharePercent: readResearchSetting(reader, settings.maxLanguageSharePercent),
    deepRankSharePercent: readResearchSetting(reader, settings.deepRankSharePercent),
    newSiteSharePercent: readResearchSetting(reader, settings.newSiteSharePercent),
    extraCandidatePercent: readResearchSetting(reader, settings.extraCandidatePercent),
    readRetries: readResearchSetting(reader, settings.readRetries),
    readRetryBackoffMs: readResearchSetting(reader, settings.readRetryBackoffMs),
    standardMaxPages: readResearchSetting(reader, settings.discoveryStandardMaxPages),
    largeMaxPages: readResearchSetting(reader, settings.discoveryLargeMaxPages),
    standardMaxQueries: readResearchSetting(reader, settings.standardMaxQueries),
    largeMaxQueries: readResearchSetting(reader, settings.largeMaxQueries),
    standardMaxMinutes: readResearchSetting(reader, settings.standardMaxMinutes),
    largeMaxMinutes: readResearchSetting(reader, settings.largeMaxMinutes),
    standardMaxCostMicroUsd: readResearchSetting(reader, settings.standardMaxCostMicroUsd),
    largeMaxCostMicroUsd: readResearchSetting(reader, settings.largeMaxCostMicroUsd),
    maxLinksPerJob: readResearchSetting(reader, settings.maxLinksPerJob),
    readBatchSize: readResearchSetting(reader, settings.readBatchSize),
    newsResolvePerSlice: readResearchSetting(reader, settings.newsResolvePerSlice),
  };
}
