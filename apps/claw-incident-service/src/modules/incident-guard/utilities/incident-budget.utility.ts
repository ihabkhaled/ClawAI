import type { CachedSettingsReader } from '@claw/shared-settings';

import { INCIDENT_BUDGET_KEY_PREFIX } from '../../incidents/constants/incident-redis.constants';
import { IncidentBudgetScope } from '../../incidents/enums/incident-decision.enum';
import type {
  IncidentEventBudgetInput,
  IncidentLookupBudgetInput,
  IncidentRegistrationBudgetInput,
  IncidentRequestBudgetInput,
} from '../../incidents/types/incident-decision.types';
import { sha256Hex } from '../../incidents/utilities/incident-signature.utility';
import { incidentSettingsRegistry } from '../../tunable-settings/settings/incident.settings';
import {
  INCIDENT_DAY_SECONDS,
  INCIDENT_GLOBAL_SUBJECT,
  INCIDENT_HOUR_SECONDS,
} from '../constants/incident-guard.constants';
import type { IncidentBudgetReply, IncidentBudgetRule } from '../types/incident-guard.types';
import { addressSubject } from './incident-address.utility';

/**
 * The charge that comes before the key lookup: only what the caller can be named by without a database read, the
 * account of the token and the address. The limits are the account and address limits of the request budget.
 */
export function buildLookupRules(
  input: IncidentLookupBudgetInput,
  reader: CachedSettingsReader,
): IncidentBudgetRule[] {
  const { settings } = incidentSettingsRegistry;
  const windowSeconds = reader.get(settings.budgetWindowSeconds);
  return [
    {
      scope: IncidentBudgetScope.LOOKUP_ACCOUNT,
      subject: input.userId,
      limit: reader.get(settings.requestsPerAccount),
    },
    {
      scope: IncidentBudgetScope.LOOKUP_ADDRESS,
      subject: addressSubject(input.address),
      limit: reader.get(settings.requestsPerAddress),
    },
  ].map((rule) => ({ ...rule, cost: 1, windowSeconds }));
}

/** Narrow to broad: see `INCIDENT_BUDGET_SCRIPT`. Throws when the limits were never readable. */
export function buildRequestRules(
  input: IncidentRequestBudgetInput,
  reader: CachedSettingsReader,
): IncidentBudgetRule[] {
  const { settings } = incidentSettingsRegistry;
  const windowSeconds = reader.get(settings.budgetWindowSeconds);
  const account = input.isNewAccount
    ? { scope: IncidentBudgetScope.NEW_ACCOUNT, limit: reader.get(settings.requestsPerNewAccount) }
    : { scope: IncidentBudgetScope.ACCOUNT, limit: reader.get(settings.requestsPerAccount) };
  return [
    {
      scope: IncidentBudgetScope.KEY,
      subject: input.keyId,
      limit: reader.get(settings.requestsPerKey),
    },
    {
      // The account is part of the subject: an installation id is chosen by the client, so two accounts may share one.
      scope: IncidentBudgetScope.INSTALLATION,
      subject: `${input.userId}\n${input.installationId}`,
      limit: reader.get(settings.requestsPerInstallation),
    },
    { ...account, subject: input.userId },
    {
      scope: IncidentBudgetScope.ADDRESS,
      subject: addressSubject(input.address),
      limit: reader.get(settings.requestsPerAddress),
    },
    {
      scope: IncidentBudgetScope.GLOBAL,
      subject: INCIDENT_GLOBAL_SUBJECT,
      limit: reader.get(settings.requestsGlobal),
    },
  ].map((rule) => ({ ...rule, cost: 1, windowSeconds }));
}

/** A batch with no readable event still costs one. A count that is not a count throws: it could give budget back. */
export function buildEventRules(
  input: IncidentEventBudgetInput,
  reader: CachedSettingsReader,
): IncidentBudgetRule[] {
  if (!Number.isSafeInteger(input.eventCount) || input.eventCount < 0) {
    throw new RangeError('event count is not a count');
  }
  const { settings } = incidentSettingsRegistry;
  const cost = Math.max(1, input.eventCount);
  return [
    {
      scope: IncidentBudgetScope.ACCOUNT_EVENTS_DAY,
      subject: input.userId,
      cost,
      limit: reader.get(settings.eventsPerAccountPerDay),
      windowSeconds: INCIDENT_DAY_SECONDS,
    },
    {
      scope: IncidentBudgetScope.GLOBAL_EVENTS_DAY,
      subject: INCIDENT_GLOBAL_SUBJECT,
      cost,
      limit: reader.get(settings.eventsGlobalPerDay),
      windowSeconds: INCIDENT_DAY_SECONDS,
    },
  ];
}

export function buildRegistrationRules(
  input: IncidentRegistrationBudgetInput,
  reader: CachedSettingsReader,
): IncidentBudgetRule[] {
  const limit = reader.get(incidentSettingsRegistry.settings.registrationsPerHour);
  return [`account\n${input.userId}`, `address\n${addressSubject(input.address)}`].map(
    (subject) => ({
      scope: IncidentBudgetScope.REGISTRATION,
      subject,
      cost: 1,
      limit,
      windowSeconds: INCIDENT_HOUR_SECONDS,
    }),
  );
}

export function budgetKey(rule: IncidentBudgetRule): string {
  return `${INCIDENT_BUDGET_KEY_PREFIX}${rule.scope}:${sha256Hex(rule.subject)}`;
}

export function budgetArguments(rules: readonly IncidentBudgetRule[]): string[] {
  return rules.flatMap((rule) => [
    String(rule.cost),
    String(rule.limit),
    String(rule.windowSeconds),
  ]);
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/** Null for any reply that does not prove what happened. The caller must refuse on null. */
export function parseBudgetReply(reply: unknown, ruleCount: number): IncidentBudgetReply | null {
  if (!Array.isArray(reply) || reply.length !== 3) return null;
  const [refusedIndex, ttlSeconds, charged]: unknown[] = reply;
  if (!isCount(refusedIndex) || !isCount(ttlSeconds) || !isCount(charged)) return null;
  const expectedCharged = refusedIndex === 0 ? ruleCount : refusedIndex;
  return charged === expectedCharged && refusedIndex <= ruleCount
    ? { refusedIndex, ttlSeconds }
    : null;
}
