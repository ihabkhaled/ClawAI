import { type CounterDefinition, type HistogramDefinition } from '@claw/shared-utilities';

import { ResearchWorkflowKind } from '../../../common/enums/research-workflow-kind.enum';
import { SearchProviderKind } from '../../../common/enums/search-provider-kind.enum';
import { SearchProviderRunStatus } from '../../../common/enums/search-provider-run-status.enum';
import { FetchStrategyKind, PlatformApiKind } from '../../../generated/prisma';
import { ResearchDepthLimitReason } from '../../governance/enums/research-depth-limit-reason.enum';
import { ResearchSpendKind } from '../../governance/enums/research-spend-kind.enum';
import {
  DeepResearchJobOutcome,
  DeepResearchMeasure,
  ResearchCallOutcome,
  ResearchFetchOutcome,
  ResearchRunMetricOutcome,
} from '../enums/research-metric-outcome.enum';

/** A provider, platform or page call: the search ceiling is 20 s, a fetch chain 60 s. */
const CALL_SECONDS_BUCKETS: readonly number[] = [0.25, 0.5, 1, 2, 4, 8, 12, 20, 30, 60];
const RUN_SECONDS_BUCKETS: readonly number[] = [1, 2, 5, 10, 20, 30, 45, 60, 90, 120, 300];

/** Every label value is a bounded enum: never a user, thread, query, URL or provider name (rules/19). */
export const RESEARCH_PROVIDER_CALLS_METRIC: CounterDefinition = {
  name: 'claw_research_search_provider_calls_total',
  help: 'Search provider calls, by provider kind and outcome.',
  labels: {
    provider: Object.values(SearchProviderKind),
    outcome: Object.values(SearchProviderRunStatus),
  },
};

export const RESEARCH_PROVIDER_LATENCY_METRIC: HistogramDefinition = {
  name: 'claw_research_search_provider_latency_seconds',
  help: 'Time one search provider call took.',
  labels: { provider: Object.values(SearchProviderKind) },
  buckets: CALL_SECONDS_BUCKETS,
};

export const RESEARCH_PLATFORM_CALLS_METRIC: CounterDefinition = {
  name: 'claw_research_platform_calls_total',
  help: 'Official platform API calls, by API and outcome.',
  labels: {
    api: Object.values(PlatformApiKind),
    outcome: Object.values(ResearchCallOutcome),
  },
};

export const RESEARCH_FETCH_METRIC: CounterDefinition = {
  name: 'claw_research_page_fetches_total',
  help: 'Page fetches, by outcome and by the fetch strategy that served them.',
  labels: {
    outcome: Object.values(ResearchFetchOutcome),
    strategy: [...Object.values(FetchStrategyKind), 'none'],
  },
};

export const RESEARCH_FETCH_DURATION_METRIC: HistogramDefinition = {
  name: 'claw_research_page_fetch_duration_seconds',
  help: 'Time the fetch chain took for a page it served.',
  labels: { strategy: [...Object.values(FetchStrategyKind), 'none'] },
  buckets: CALL_SECONDS_BUCKETS,
};

export const RESEARCH_RUNS_METRIC: CounterDefinition = {
  name: 'claw_research_runs_total',
  help: 'Research runs, by workflow, outcome and the depth they ran at.',
  labels: {
    workflow: Object.values(ResearchWorkflowKind),
    outcome: Object.values(ResearchRunMetricOutcome),
    depth: ['0', '1', '2', '3', '4', '5', 'none'],
  },
};

export const RESEARCH_RUN_DURATION_METRIC: HistogramDefinition = {
  name: 'claw_research_run_duration_seconds',
  help: 'Time one research run took, by the depth it ran at.',
  labels: { depth: ['0', '1', '2', '3', '4', '5', 'none'] },
  buckets: RUN_SECONDS_BUCKETS,
};

export const RESEARCH_DEPTH_LIMITED_METRIC: CounterDefinition = {
  name: 'claw_research_depth_limited_total',
  help: 'Runs that got a lower depth than they asked for, by reason.',
  labels: { reason: Object.values(ResearchDepthLimitReason) },
};

export const RESEARCH_UNITS_METRIC: CounterDefinition = {
  name: 'claw_research_units_total',
  help: 'Metered calls that delivered, by kind.',
  labels: { kind: Object.values(ResearchSpendKind) },
};

export const RESEARCH_SPEND_METRIC: CounterDefinition = {
  name: 'claw_research_estimated_cost_micro_usd_total',
  help: "Estimated spend in micro-USD from the admin's unit prices, by kind.",
  labels: { kind: Object.values(ResearchSpendKind) },
};

export const MS_PER_SECOND = 1000;

/** K1: pages read with real text / pages attempted (a robots refusal is never attempted, so it is not counted). */
export const RESEARCH_DEEP_PAGES_METRIC: CounterDefinition = {
  name: 'claw_research_deep_pages_total',
  help: 'Deep research page reads attempted, by outcome (K1 page success).',
  labels: { outcome: Object.values(DeepResearchMeasure) },
};

/** K2: searches answered / searches sent. */
export const RESEARCH_DEEP_SEARCHES_METRIC: CounterDefinition = {
  name: 'claw_research_deep_searches_total',
  help: 'Deep research result-page requests sent to the engines, by outcome (K2 search success).',
  labels: { outcome: Object.values(DeepResearchMeasure) },
};

/** K3: jobs that delivered a report / jobs started. */
export const RESEARCH_DEEP_JOBS_METRIC: CounterDefinition = {
  name: 'claw_research_deep_jobs_total',
  help: 'Deep research jobs ended, by outcome (K3 job success).',
  labels: { outcome: Object.values(DeepResearchJobOutcome) },
};
