import { detectUrlsInText } from '@claw/shared-utilities';

import {
  RESEARCH_DEFAULT_SEARCH_DEPTH,
  RESEARCH_PLANNER_MAX_PAGES,
} from '../../../common/constants/research-gate.constants';
import { PlannedResearchAction } from '../../../common/enums/planned-research-action.enum';
import { ResearchRenderHint } from '../../../common/enums/research-render-hint.enum';
import { firstToLastBraceSpan } from '../../../common/utilities/brace-span.utility';
import {
  PLANNER_NARRATION_MAX_CHARS,
  PLANNER_QUERY_MAX_CHARS,
  PLANNER_THINKING_MAX_CHARS,
} from '../constants/research-plan.constants';
import type {
  CrawlFollowUp,
  ResearchPlan,
  ResearchPlanOptions,
} from '../types/research-gate.types';
import type { ResearchUrlProvenance } from '../types/research-url-provenance.types';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { claimsCannotViewAttachment } from './attachment-awareness.utility';
import {
  buildResearchAddressIndex,
  isProvenAddress,
  researchAddressKey,
} from './research-url-provenance.utility';

const ACTIONS = new Set<string>(Object.values(PlannedResearchAction));

/**
 * Reads the planner's reply into a plan, or null when it is unusable.
 *
 * Null — never a default — so the caller moves on to the NEXT configured model.
 * The old gate turned a malformed reply into "no web", which ended the fallback
 * walk on the first bad answer and made the list of fallback models decorative.
 *
 * Two things are enforced here rather than trusted to the model:
 * - Every URL the user wrote is kept and must be opened (rule 41: a link is
 *   opened, never merely searched for). A model that answers "search" for
 *   "summarise example.com" is overruled to crawl-then-search.
 * - A URL the model adds is kept only when something other than a model provides
 *   it (`isProvenAddress`): the user typed it, a search or a read page returned
 *   it, or it is the platform's own site. An invented one is dropped and, when
 *   that leaves nothing to crawl, the plan searches instead. Without
 *   `options.provenance` only this message's links survive.
 */
export function parseResearchPlan(
  raw: string,
  userUrls: readonly string[],
  options: ResearchPlanOptions = {},
): ResearchPlan | null {
  const parsed = extractJsonObject(raw);
  if (parsed === null || typeof parsed['action'] !== 'string' || !ACTIONS.has(parsed['action'])) {
    return null;
  }
  let action = parsed['action'] as PlannedResearchAction;
  const { urls, dropped } = mergeUrls(userUrls, parsed['urls'], options.provenance);

  if (
    userUrls.length > 0 &&
    (action === PlannedResearchAction.ANSWER || action === PlannedResearchAction.SEARCH)
  ) {
    action = PlannedResearchAction.CRAWL_THEN_SEARCH;
  }
  if (
    urls.length === 0 &&
    (action === PlannedResearchAction.CRAWL || action === PlannedResearchAction.CRAWL_THEN_SEARCH)
  ) {
    action = PlannedResearchAction.SEARCH;
  }
  // Its sentences describe reading a page that will not be read (rule 41, rule 50 §8).
  const narrates = dropped === 0;

  return {
    action,
    urls:
      action === PlannedResearchAction.SEARCH || action === PlannedResearchAction.ANSWER
        ? []
        : urls,
    query: readQuery(parsed['query']),
    maxPages: readMaxPages(
      parsed['maxPages'],
      options.defaultMaxPages ?? chatSettingsRegistry.settings.researchPlannerMaxPages.default,
    ),
    ...readRenderHint(parsed['render'], action),
    narration: narrates ? readNarration(parsed['narration']) : '',
    thinking: narrates
      ? guardThinking(
          readThinking(parsed['thinking']),
          options.hasAttachments === true && action === PlannedResearchAction.ANSWER,
        )
      : '',
    decidedBy: null,
    // The planner writes no sub-questions, languages or depth: the council fills them (`applyCouncilToPlan`).
    subQuestions: [],
    languages: [],
    platforms: [],
    depth: defaultResearchDepth(action),
  };
}

/** Depth for a plan no council sized: a quick lookup when it searches, nothing otherwise. */
export function defaultResearchDepth(action: PlannedResearchAction): number {
  return action === PlannedResearchAction.SEARCH ||
    action === PlannedResearchAction.CRAWL_THEN_SEARCH
    ? RESEARCH_DEFAULT_SEARCH_DEPTH
    : 0;
}

/**
 * The planner's reasoning is shown as the assistant's thinking, so it must not
 * claim the AI cannot view attachments (ADR-152): that is false of the
 * answering step, which always receives them. A planner that merely decided "no
 * web needed" for a turn with attachments has nothing to explain either.
 */
function guardThinking(thinking: string, dropAll: boolean): string {
  return dropAll || claimsCannotViewAttachment(thinking) ? '' : thinking;
}

/** Reads the post-crawl re-plan, or null when it is unusable. */
export function parseCrawlFollowUp(raw: string): CrawlFollowUp | null {
  const parsed = extractJsonObject(raw);
  if (parsed === null || typeof parsed['needsSearch'] !== 'boolean') {
    return null;
  }
  return {
    needsSearch: parsed['needsSearch'],
    query: readQuery(parsed['query']),
    narration: readNarration(parsed['narration']),
    thinking: readThinking(parsed['thinking']),
  };
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  // One linear read; the greedy regex it replaces was quadratic on unclosed braces.
  const object = firstToLastBraceSpan(raw);
  if (object === null) {
    return null;
  }
  try {
    const value: unknown = JSON.parse(object);
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * The user's links, then the model's additions that something other than a model provides. `dropped` counts the
 * rest: addresses the model invented.
 */
function mergeUrls(
  userUrls: readonly string[],
  modelUrls: unknown,
  provenance: ResearchUrlProvenance | undefined,
): { urls: string[]; dropped: number } {
  const index = buildResearchAddressIndex({
    typedTexts: provenance?.typedTexts ?? [],
    readUrls: [...userUrls, ...(provenance?.readUrls ?? [])],
    ...(provenance?.siteUrl === undefined ? {} : { siteUrl: provenance.siteUrl }),
  });
  const urls = [...userUrls];
  const listed = new Set(userUrls.map(researchAddressKey));
  let dropped = 0;
  for (const url of detectedModelUrls(modelUrls)) {
    if (!isProvenAddress(url, index)) {
      dropped += 1;
    } else if (!listed.has(researchAddressKey(url))) {
      listed.add(researchAddressKey(url));
      urls.push(url);
    }
  }
  return { urls, dropped };
}

/**
 * Re-detected, not trusted: the same detector that reads user text, so a
 * model-written URL passes exactly the checks a user-written one does.
 */
function detectedModelUrls(modelUrls: unknown): string[] {
  const values: unknown[] = Array.isArray(modelUrls) ? modelUrls : [];
  return values.flatMap((value) =>
    typeof value === 'string' ? detectUrlsInText(value, { max: 1 }) : [],
  );
}

function readQuery(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length < 2 ? null : trimmed.slice(0, PLANNER_QUERY_MAX_CHARS);
}

function readMaxPages(value: unknown, fallback: number): number {
  return typeof value !== 'number' || !Number.isFinite(value) || value < 1
    ? fallback
    : Math.min(Math.floor(value), RESEARCH_PLANNER_MAX_PAGES);
}

/**
 * The planner's optional tier-ordering hint. Only the two known values are
 * accepted (anything else is dropped, not guessed), and only for actions that
 * open pages: a "search"/"answer" plan has no page to render.
 */
function readRenderHint(
  value: unknown,
  action: PlannedResearchAction,
): { render?: ResearchRenderHint } {
  const opensPages =
    action === PlannedResearchAction.CRAWL || action === PlannedResearchAction.CRAWL_THEN_SEARCH;
  if (!opensPages || typeof value !== 'string') {
    return {};
  }
  const hint = value.trim().toLowerCase();
  return hint === ResearchRenderHint.JS || hint === ResearchRenderHint.STEALTH
    ? { render: hint }
    : {};
}

function readNarration(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, PLANNER_NARRATION_MAX_CHARS) : '';
}

function readThinking(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, PLANNER_THINKING_MAX_CHARS) : '';
}
