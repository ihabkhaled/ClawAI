import { effectiveKind } from '../explorer/classify-verdict';
import { TAMPER_SOURCE } from '../explorer/severity.constants';
import { NO_CONTENT_OUTCOMES } from '../outcome/attack-outcome.constants';
import type { WatchdogEvent } from '../shared/event-bus';
import { logger } from '../shared/logger';
import { SUPPRESSION_CACHE_MS } from './triage.constants';
import { mongoTriageRepository } from './triage.repository';
import type { SuppressionRule, SuppressionSubject, TriageRepositoryPort } from './triage.types';

/**
 * The id of the first active rule that covers this alert, else null. Never matches a tamper signal, or
 * an outcome that is not a known "nothing was returned": served, server-error, unknown and any value
 * this code does not know all stay loud.
 */
export function isSuppressed(
  rules: readonly SuppressionRule[],
  subject: SuppressionSubject,
  now: Date,
): string | null {
  const { kind, source, path, outcome } = subject;
  if (source === TAMPER_SOURCE) return null;
  if (
    outcome !== null &&
    outcome !== undefined &&
    !NO_CONTENT_OUTCOMES.some((quiet) => quiet === outcome)
  ) {
    return null;
  }
  const match = rules.find(
    (rule) =>
      rule.revokedAt === null &&
      rule.expiresAt.getTime() > now.getTime() &&
      rule.kind === kind &&
      (rule.source === null || rule.source === source) &&
      (rule.pathPrefix === null || (path?.startsWith(rule.pathPrefix) ?? false)),
  );
  return match?.id ?? null;
}

const cache: { rules: SuppressionRule[]; loadedAt: number } = { rules: [], loadedAt: -Infinity };

export function clearSuppressionCache(): void {
  cache.loadedAt = -Infinity;
}

/**
 * The active rules, cached briefly. When they cannot be read the answer is "no rules", never the old
 * copy: a database problem must not keep an alert quiet.
 */
export async function loadActiveSuppressions(
  repository: TriageRepositoryPort = mongoTriageRepository,
  now: Date = new Date(),
): Promise<SuppressionRule[]> {
  if (now.getTime() - cache.loadedAt < SUPPRESSION_CACHE_MS) return cache.rules;
  try {
    cache.rules = await repository.listActiveSuppressions(now);
    cache.loadedAt = now.getTime();
    return cache.rules;
  } catch (error) {
    clearSuppressionCache();
    logger.warn(
      { error: (error as Error).message },
      'loadActiveSuppressions: unreadable, suppressing nothing',
    );
    return [];
  }
}

/** True when a rule covers the alert; counts the hit. A failed count never changes the answer. */
export async function applySuppression(
  subject: SuppressionSubject,
  repository: TriageRepositoryPort = mongoTriageRepository,
  now: Date = new Date(),
): Promise<boolean> {
  const ruleId = isSuppressed(await loadActiveSuppressions(repository, now), subject, now);
  if (ruleId === null) return false;
  await repository.addSuppressionHit(ruleId).catch((error: unknown) => {
    logger.warn({ ruleId, error: (error as Error).message }, 'applySuppression: hit not counted');
  });
  return true;
}

function toSubject(event: WatchdogEvent): SuppressionSubject {
  const { outcome, evidence } = event.rawEvidence;
  const path = (evidence as { path?: unknown } | null | undefined)?.path;
  return {
    kind: effectiveKind(event.rawEvidence),
    source: event.source,
    path: typeof path === 'string' ? path : null,
    // The stored value as it is: one this code does not know must not pass for "not a request".
    outcome: outcome === undefined || outcome === null ? null : String(outcome),
  };
}

/** The alert pipeline's question: does a rule keep this event's alert from being sent? */
export function suppressesEvent(
  event: WatchdogEvent,
  repository: TriageRepositoryPort = mongoTriageRepository,
  now: Date = new Date(),
): Promise<boolean> {
  return applySuppression(toSubject(event), repository, now);
}
