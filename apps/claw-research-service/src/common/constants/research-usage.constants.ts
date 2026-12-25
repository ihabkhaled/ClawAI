import type { ReservedResearchFeature } from '../types/research-usage.types';

/** The message key every research plan refusal carries (the runtime-crawl guard's too). */
export const RESEARCH_PLAN_REFUSAL_MESSAGE_KEY = 'errors.plan.featureDisabled';

/** What a run's warnings say, so the answering model and the user learn why a step did not happen. */
export const RESEARCH_ALLOWANCE_REFUSAL_MESSAGES: ReadonlyMap<ReservedResearchFeature, string> =
  new Map<ReservedResearchFeature, string>([
    ['WEB_SEARCH', 'The web search allowance of your plan does not cover this search.'],
    ['WEB_FETCH', 'The web page reading allowance of your plan does not cover this page.'],
    ['WEB_EXTRACT', 'The web extraction allowance of your plan does not cover this page.'],
  ]);

/** Auth's trial refusals, with the sentences it sends itself. */
export const TRIAL_REFUSAL_MESSAGES: ReadonlyMap<string, string> = new Map([
  ['PLAN_TRIAL_EXPIRED', 'Plan trial expired'],
  ['PLAN_TRIAL_ALREADY_USED', 'Plan trial already used'],
]);

/**
 * Search kinds that cost nothing until a price is stored: SearXNG runs on the operator's own machine, and
 * an Ollama cloud answer with no published price is neither refused nor charged, here as for its models.
 */
export const RESEARCH_FREE_WHEN_UNPRICED_KINDS: ReadonlySet<string> = new Set([
  'SEARXNG',
  'OLLAMA_WEB',
]);
