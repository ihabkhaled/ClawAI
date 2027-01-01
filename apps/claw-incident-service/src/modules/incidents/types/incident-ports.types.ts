import type { PrismaSession } from '../../../generated/prisma/client';
import type { IncidentConfigKey } from '../enums/incident-config-key.enum';
import type { IncidentChallengeOutcome } from '../enums/incident-decision.enum';
import type { IncidentMetric } from '../enums/incident-metric.enum';
import type { FixReviewDto } from '../dto/incident-fix.dto';
import type { IncidentRowPageDto } from '../dto/incident-page.dto';
import type { IncidentAuditEntry } from './incident-audit.types';
import type { FixRequestView } from './incident-fix.types';
import type { IncidentConfigChange, IncidentConfigView } from './incident-config.types';
import type {
  IncidentBudgetDecision,
  IncidentEventBudgetInput,
  IncidentLookupBudgetInput,
  IncidentNonceDecision,
  IncidentNonceInput,
  IncidentRegistrationBudgetInput,
  IncidentRequestBudgetInput,
} from './incident-decision.types';
import type { IncidentSanitizerInput, SanitizedIncidentText } from './incident-event.types';
import type { IncidentSigningKey } from './incident-key.types';
import type { IncidentPage } from './incident-view.types';

/** Token INCIDENT_BUDGETS. Fails closed and never throws: an error, a timeout or a bad reply is UNAVAILABLE. */
export interface IncidentBudgetPort {
  /** Before any database read for the request: bounds what made-up key ids can cost. */
  consumeLookup(input: IncidentLookupBudgetInput): Promise<IncidentBudgetDecision>;
  consumeRequest(input: IncidentRequestBudgetInput): Promise<IncidentBudgetDecision>;
  consumeEvents(input: IncidentEventBudgetInput): Promise<IncidentBudgetDecision>;
  consumeRegistration(input: IncidentRegistrationBudgetInput): Promise<IncidentBudgetDecision>;
}

/** Token INCIDENT_NONCES. Never throws. */
export interface IncidentNoncePort {
  /** Call only after the signature verified. */
  claim(input: IncidentNonceInput): Promise<IncidentNonceDecision>;
  /** Stores a fresh challenge for the user; null when the store cannot be written. */
  issueChallenge(userId: string): Promise<{ challenge: string; expiresAt: Date } | null>;
  /** Reads and deletes in one step, so a challenge works once whatever the answer. */
  consumeChallenge(userId: string, challenge: string): Promise<IncidentChallengeOutcome>;
}

/** Token INCIDENT_CONFIG. Reads go through a cache of `incident.configCacheSeconds`. */
export interface IncidentConfigPort {
  /** False when OFF or missing. Throws the 503 UNAVAILABLE when the table cannot be read. */
  isOn(key: IncidentConfigKey): Promise<boolean>;
  /** Same failure rule. An empty or missing list enrols nobody. */
  isEnrolled(userId: string): Promise<boolean>;
  list(): Promise<IncidentConfigView[]>;
  /** Compare-and-set on `expectedVersion`, with its audit row in the same transaction. Throws VERSION_CONFLICT. */
  update(change: IncidentConfigChange): Promise<IncidentConfigView>;
}

/** Token INCIDENT_AUDIT. Pass the transaction client to write the row with the change it describes. */
export interface IncidentAuditPort {
  record(entry: IncidentAuditEntry, transaction?: PrismaSession): Promise<void>;
}

/** Token INCIDENT_KEYS. */
export interface IncidentKeyPort {
  /** Null for an unknown, revoked, out-of-grace or foreign key: the caller cannot tell which. */
  findSigningKey(keyId: string, userId: string): Promise<IncidentSigningKey | null>;
  /** Account erasure: deletes every key row of the account. Returns how many. */
  deleteAllForUser(userId: string): Promise<number>;
}

/** Token INCIDENT_SANITIZER. Pure and total: hostile input gives a quarantine, never an exception. */
export interface IncidentSanitizerPort {
  sanitize(input: IncidentSanitizerInput): SanitizedIncidentText;
}

/** Token INCIDENT_QUEUE. */
export interface IncidentQueuePort {
  /**
   * Publishes ids of newly stored, VALIDATED events. Never throws: a failed publish is counted, and the sweeper
   * re-queues rows whose `grouped_at` is still null.
   */
  announceStored(eventIds: readonly string[]): Promise<void>;
}

/** Token INCIDENT_METRICS. Labels are fixed enum values only, never request text. */
export interface IncidentMetricsPort {
  increment(
    metric: IncidentMetric,
    amount?: number,
    labels?: Readonly<Record<string, string>>,
  ): void;
}

/** Token INCIDENT_FIX_REVIEW. The admin side of fix requests: read them and decide. */
export interface IncidentFixReviewPort {
  list(actorId: string, page: IncidentRowPageDto): Promise<IncidentPage<FixRequestView>>;
  /** Only PREPARED can become REVIEWED; PREPARED, PROPOSED or CLAIMED (stops the run) can become REJECTED. Else 409. */
  review(actorId: string, id: string, decision: FixReviewDto): Promise<FixRequestView>;
}
