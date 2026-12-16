import type {
  CachedSettingsReader,
  SettingDefinition,
  SettingType,
  SettingValueByType,
} from '@claw/shared-settings';

import {
  RESEARCH_EXTRACTION_BUDGET_MS,
  RESEARCH_RUN_DEADLINE_CEILING_MS,
} from '../../../common/constants/research-run-budget.constants';

import type { DepthBudget, GoogleBudget } from '../../research/types/research-engine.types';
import { researchSettingsRegistry } from '../settings/research.settings';

const { settings } = researchSettingsRegistry;

/** Every deeper-research number of one run, read once so a run never sees two values of one key. */
export type ResearchTunables = {
  /** Merged hits one search keeps (a research run only). */
  mergedResultsCap: number;
  /** Results each provider is asked for, per workflow family. */
  resultsPerProvider: { search: number; fetch: number; extract: number };
  searchAutoCeilingMs: number;
  paidExpansionMaxPerRun: number;
  exaMaxCharacters: number;
  serpApiExtraRows: number;
  useProviderContent: boolean;
  providerContentMinChars: number;
  /** Pages of a run with no depth. */
  fetchTopN: number;
  fetchMaxPerHost: number;
  fetchConcurrency: number;
  /** Already limited to the run deadline (see `ensureDeadlineOrder`). */
  fetchPhaseDeadlineMs: number;
  runWorkDeadlineMs: number;
  depthBudgets: readonly DepthBudget[];
  googleBudgets: readonly GoogleBudget[];
};

/**
 * Reads one setting. A missing reader (a hand-built service in a test) or a reader that throws serves the registry
 * default: a research run must never fail because the settings table blinked.
 */
export function readResearchSetting<T extends SettingType>(
  reader: CachedSettingsReader | undefined,
  definition: SettingDefinition<T>,
): SettingValueByType[T] {
  if (reader === undefined) {
    return definition.default;
  }
  try {
    return reader.get(definition);
  } catch {
    return definition.default;
  }
}

/** The depth rows, indexed 0-5, as the registry holds them. */
function depthRows(reader: CachedSettingsReader | undefined): {
  depthBudgets: DepthBudget[];
  googleBudgets: GoogleBudget[];
} {
  const rows = [
    [settings.depthQueries0, settings.depthPages0, settings.googleQueries0, settings.googlePages0],
    [settings.depthQueries1, settings.depthPages1, settings.googleQueries1, settings.googlePages1],
    [settings.depthQueries2, settings.depthPages2, settings.googleQueries2, settings.googlePages2],
    [settings.depthQueries3, settings.depthPages3, settings.googleQueries3, settings.googlePages3],
    [settings.depthQueries4, settings.depthPages4, settings.googleQueries4, settings.googlePages4],
    [settings.depthQueries5, settings.depthPages5, settings.googleQueries5, settings.googlePages5],
  ] as const;
  return {
    depthBudgets: rows.map(([queries, pages]) => ({
      queries: readResearchSetting(reader, queries),
      fetchTopN: readResearchSetting(reader, pages),
    })),
    googleBudgets: rows.map(([, , googleQueries, googlePages]) => ({
      queries: readResearchSetting(reader, googleQueries),
      primaryPages: readResearchSetting(reader, googlePages),
    })),
  };
}

/**
 * The page phase and the run deadline hold together whatever was stored: the phase never outlasts the run, and the
 * run keeps `EXTRACTION_MARGIN_MS` after the phase for extraction and the answer. The registry relation refuses a
 * stored pair that breaks the first rule; this guards the second, which no relation can state.
 */
export function ensureDeadlineOrder(
  phaseMs: number,
  runMs: number,
): { phaseMs: number; runMs: number } {
  const run = Math.min(
    Math.max(runMs, phaseMs + RESEARCH_EXTRACTION_BUDGET_MS),
    RESEARCH_RUN_DEADLINE_CEILING_MS,
  );
  return { phaseMs: Math.min(phaseMs, run), runMs: run };
}

/** What a run uses when no reader exists or every key is at its default. */
export function readResearchTunables(reader?: CachedSettingsReader): ResearchTunables {
  const read = <T extends SettingType>(definition: SettingDefinition<T>): SettingValueByType[T] =>
    readResearchSetting(reader, definition);
  const search = read(settings.resultsPerProviderSearch);
  const deadlines = ensureDeadlineOrder(
    read(settings.fetchPhaseDeadlineMs),
    read(settings.runWorkDeadlineMs),
  );
  return {
    mergedResultsCap: read(settings.mergedResultsCap),
    resultsPerProvider: {
      search,
      fetch: read(settings.resultsPerProviderFetch),
      // A deeper mode never looks at fewer results than the search-only one.
      extract: Math.max(search, read(settings.resultsPerProviderExtract)),
    },
    searchAutoCeilingMs: read(settings.searchAutoCeilingMs),
    paidExpansionMaxPerRun: read(settings.paidExpansionMaxPerRun),
    exaMaxCharacters: read(settings.exaMaxCharacters),
    serpApiExtraRows: read(settings.serpApiExtraRows),
    useProviderContent: read(settings.useProviderContent),
    providerContentMinChars: read(settings.providerContentMinChars),
    fetchTopN: read(settings.fetchTopN),
    fetchMaxPerHost: read(settings.fetchMaxPerHost),
    fetchConcurrency: read(settings.fetchConcurrency),
    fetchPhaseDeadlineMs: deadlines.phaseMs,
    runWorkDeadlineMs: deadlines.runMs,
    ...depthRows(reader),
  };
}

/** The registry defaults as a snapshot: a test or a hand-built caller with no reader. */
export const DEFAULT_RESEARCH_TUNABLES: ResearchTunables = readResearchTunables();
