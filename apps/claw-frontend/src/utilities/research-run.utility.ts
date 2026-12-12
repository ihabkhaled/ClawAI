import {
  RESEARCH_RUN_ACTIVE_STATUS,
  RESEARCH_RUN_ERROR_KEYS,
  RESEARCH_RUN_POLL_MAX_AGE_MS,
  RESEARCH_RUN_STATUS_KEYS,
  RESEARCH_RUN_WORKFLOW_KEYS,
} from '@/constants/research.constants';
import type { ChatMessage, ResearchRun, TranslateFunction } from '@/types';

/** The translated workflow of a run, or the stored value when the service is newer than the app. */
export function researchRunWorkflowLabel(workflow: string, t: TranslateFunction): string {
  const key = RESEARCH_RUN_WORKFLOW_KEYS.get(workflow);
  return key === undefined ? workflow : t(key);
}

/** The translated status of a run, or the stored value when unknown. */
export function researchRunStatusLabel(status: string, t: TranslateFunction): string {
  const key = RESEARCH_RUN_STATUS_KEYS.get(status);
  return key === undefined ? status : t(key);
}

/**
 * The provenance badge under an answer that was researched: "Research: <workflow>" with the number of
 * items when the roadmap carries one. Null when the answer has no research summary.
 */
export function describeResearchBadge(
  summary: { workflow?: string | null; itemCount?: number } | null | undefined,
  t: TranslateFunction,
): string | null {
  if (summary === null || summary === undefined || typeof summary.workflow !== 'string') {
    return null;
  }
  const workflow = researchRunWorkflowLabel(summary.workflow, t);
  return typeof summary.itemCount === 'number'
    ? t('uiText.researchWorkflowItems', { workflow, count: summary.itemCount })
    : t('uiText.researchWorkflow', { workflow });
}

/**
 * The sentence for a failed run's `errorMessageKey`, or null when the key is absent, unknown to
 * this build or does not resolve: the caller then falls back to the stored `errorMessage`.
 */
export function researchRunErrorText(
  key: string | null | undefined,
  t: TranslateFunction,
): string | null {
  if (key === null || key === undefined || !RESEARCH_RUN_ERROR_KEYS.has(key)) {
    return null;
  }
  const text = t(key);
  return text === key || text === '' ? null : text;
}

/** A run's start time written for the app's language; empty for an unreadable value. */
export function formatResearchRunDate(value: string, locale: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

/** True while a listed run can still change: RUNNING and younger than `RESEARCH_RUN_POLL_MAX_AGE_MS`. */
export function hasActiveResearchRun(
  runs: readonly Pick<ResearchRun, 'status' | 'startedAt'>[],
  nowMs: number,
): boolean {
  return runs.some((run) => {
    if (run.status !== RESEARCH_RUN_ACTIVE_STATUS) {
      return false;
    }
    const startedMs = Date.parse(run.startedAt);
    return Number.isFinite(startedMs) && nowMs - startedMs <= RESEARCH_RUN_POLL_MAX_AGE_MS;
  });
}

export function getResearchRunFromMessage(message: ChatMessage): ResearchRun | null {
  const metadata = message.metadata;
  if (metadata === null || typeof metadata !== 'object') {
    return null;
  }

  const research = metadata['research'];
  if (research === null || typeof research !== 'object') {
    return null;
  }

  const run = research as Record<string, unknown>;
  const bundle = run['bundle'];
  const trace = run['trace'];
  if (bundle === null || typeof bundle !== 'object' || !Array.isArray(trace)) {
    return null;
  }
  const bundleRecord = bundle as Record<string, unknown>;
  const providerSelection =
    bundleRecord['providerSelection'] !== null &&
    typeof bundleRecord['providerSelection'] === 'object'
      ? (bundleRecord['providerSelection'] as Record<string, unknown>)
      : {};

  if (typeof run['id'] !== 'string' && typeof run['runId'] !== 'string') {
    return null;
  }

  return {
    id: typeof run['id'] === 'string' ? run['id'] : (run['runId'] as string),
    userId: typeof run['userId'] === 'string' ? run['userId'] : 'unknown',
    requestedModel: typeof run['requestedModel'] === 'string' ? run['requestedModel'] : null,
    requestedProvider:
      typeof run['requestedProvider'] === 'string' ? run['requestedProvider'] : null,
    workflow: typeof run['workflow'] === 'string' ? run['workflow'] : 'unknown',
    intent: typeof run['intent'] === 'string' ? run['intent'] : message.content,
    status: typeof run['status'] === 'string' ? run['status'] : 'COMPLETED',
    bundle: {
      ...bundleRecord,
      providerSelection: {
        providerId:
          typeof providerSelection['providerId'] === 'string'
            ? providerSelection['providerId']
            : null,
        providerName:
          typeof providerSelection['providerName'] === 'string'
            ? providerSelection['providerName']
            : null,
        providerKind:
          typeof providerSelection['providerKind'] === 'string'
            ? providerSelection['providerKind']
            : null,
        selectionMode: providerSelection['selectionMode'] === 'explicit' ? 'explicit' : 'auto',
        fallbackUsed: providerSelection['fallbackUsed'] === true,
        attemptedProviders: Array.isArray(providerSelection['attemptedProviders'])
          ? providerSelection['attemptedProviders'].filter(
              (value): value is string => typeof value === 'string',
            )
          : [],
      },
    } as ResearchRun['bundle'],
    trace: trace as ResearchRun['trace'],
    errorMessage: typeof run['errorMessage'] === 'string' ? run['errorMessage'] : null,
    startedAt: typeof run['startedAt'] === 'string' ? run['startedAt'] : message.createdAt,
    completedAt: typeof run['completedAt'] === 'string' ? run['completedAt'] : null,
  };
}
