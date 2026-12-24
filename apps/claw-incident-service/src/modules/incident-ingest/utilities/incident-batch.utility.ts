import {
  INCIDENT_BATCH_CEILING,
  INCIDENT_OBSERVED_MAX_AGE_DAYS,
} from '../../incidents/constants/incident-event-contract.constants';
import type { IncidentEventDto } from '../../incidents/dto/incident-event.dto';
import { MS_PER_DAY, MS_PER_SECOND } from '../constants/incident-ingest.constants';
import type { StrictJsonResult } from '../types/incident-ingest.types';

/** How many events the body claims to hold, before any of them is looked at. 0 when it holds no list. */
export function claimedEventCount(parsed: StrictJsonResult): number {
  if (!parsed.ok || typeof parsed.value !== 'object' || parsed.value === null) return 0;
  const events: unknown = 'events' in parsed.value ? parsed.value.events : undefined;
  return Array.isArray(events) ? events.length : 0;
}

/** What the batch costs, good or bad: at least one event, and never more than a legal batch could hold. */
export function chargeableEventCount(claimed: number): number {
  return Math.min(Math.max(claimed, 1), INCIDENT_BATCH_CEILING);
}

export function isPlausibleObservation(
  observedAt: string,
  nowMs: number,
  skewSeconds: number,
): boolean {
  const observedMs = Date.parse(observedAt);
  return (
    observedMs <= nowMs + skewSeconds * MS_PER_SECOND &&
    observedMs >= nowMs - INCIDENT_OBSERVED_MAX_AGE_DAYS * MS_PER_DAY
  );
}

/** PostgreSQL returns a uuid in lower case, so ids are compared and stored that way. */
export function withLowerCaseId(event: IncidentEventDto): IncidentEventDto {
  return { ...event, event_id: event.event_id.toLowerCase() };
}
