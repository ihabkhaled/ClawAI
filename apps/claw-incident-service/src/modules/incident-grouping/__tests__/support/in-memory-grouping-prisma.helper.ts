import {
  IncidentEventType,
  IncidentOutcome,
  type IncidentSeverity,
  IncidentTrustStatus,
} from '../../../incidents/enums/incident-stored.enum';
import type { IncidentGroupingEvent } from '../../types/incident-grouping.types';

export type FakeEvent = IncidentGroupingEvent & {
  groupedAt: Date | null;
  incidentId: string | null;
  trustStatus: IncidentTrustStatus;
};
export type FakeIncident = {
  id: string;
  fingerprint: string;
  component: string;
  version: string;
  count: number;
  firstSeenAt: Date;
  lastSeenAt: Date;
  severity: IncidentSeverity;
  affectedVersions: string[];
};
export type FakeCounter = { day: string; fingerprint: string; outcome: string; count: number };

type ClaimWhere = {
  eventId: { in: string[] };
  groupedAt?: null;
  trustStatus?: IncidentTrustStatus;
};
type Increment = { count: { increment: number } };
type Identity = Pick<FakeIncident, 'fingerprint' | 'component' | 'version'>;
type CounterKey = Pick<FakeCounter, 'day' | 'fingerprint' | 'outcome'>;

/** Event ids that pass `z.uuid()`. */
export function eventId(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

export function fakeEvent(index: number, changes: Partial<FakeEvent> = {}): FakeEvent {
  return {
    eventId: eventId(index),
    userId: 'user-a',
    eventType: IncidentEventType.TOOL_CALL,
    outcome: IncidentOutcome.FAILURE,
    errorCode: 'EDIT_FAILED',
    toolName: 'edit_file',
    operationClass: 'WRITE',
    stackFingerprint: null,
    sanitizedMessage: 'line 12 did not match',
    extensionVersion: '1.2.3',
    receivedAt: new Date('2026-12-23T10:00:00.000Z'),
    attempt: 1,
    groupedAt: null,
    incidentId: null,
    trustStatus: IncidentTrustStatus.VALIDATED,
    ...changes,
  };
}

/**
 * The three tables the grouping writes, with what it relies on: a conditional update counts only rows that still
 * match, transactions run one after another, and a transaction that throws leaves nothing behind. Real PostgreSQL
 * locking is a live lane, not proven here.
 */
export class InMemoryGroupingPrisma {
  events: FakeEvent[];
  incidents: FakeIncident[] = [];
  counters: FakeCounter[] = [];
  /** Makes the next transactions fail at their last statement. */
  failCounterWrites = 0;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(events: FakeEvent[]) {
    this.events = events;
  }

  private matches(event: FakeEvent, where: ClaimWhere): boolean {
    return (
      where.eventId.in.includes(event.eventId) &&
      (where.groupedAt === undefined || event.groupedAt === null) &&
      (where.trustStatus === undefined || event.trustStatus === where.trustStatus)
    );
  }

  readonly incidentEvent = {
    findMany: async ({ where }: { where: ClaimWhere }): Promise<FakeEvent[]> =>
      this.events.filter((event) => this.matches(event, where)).map((event) => ({ ...event })),
    updateManyAndReturn: async (args: {
      where: ClaimWhere;
      data: Partial<FakeEvent>;
    }): Promise<FakeEvent[]> => {
      const rows = this.events.filter((event) => this.matches(event, args.where));
      for (const row of rows) Object.assign(row, args.data);
      return rows.map((row) => ({ ...row }));
    },
    updateMany: async ({ where, data }: { where: ClaimWhere; data: Partial<FakeEvent> }) => {
      const rows = this.events.filter((event) => this.matches(event, where));
      for (const row of rows) Object.assign(row, data);
      return { count: rows.length };
    },
  };

  private findIncidents(where: Identity): FakeIncident[] {
    return this.incidents.filter(
      (row) =>
        row.fingerprint === where.fingerprint &&
        row.component === where.component &&
        row.version === where.version,
    );
  }

  private findCounters(where: CounterKey): FakeCounter[] {
    return this.counters.filter(
      (row) =>
        row.day === where.day &&
        row.fingerprint === where.fingerprint &&
        row.outcome === where.outcome,
    );
  }

  readonly incident = {
    createMany: async ({ data }: { data: Omit<FakeIncident, 'id'>[] }) => {
      const fresh = data.filter((row) => this.findIncidents(row).length === 0);
      for (const row of fresh) {
        this.incidents.push({ ...row, id: `incident-${String(this.incidents.length + 1)}` });
      }
      return { count: fresh.length };
    },
    updateMany: async ({ where, data }: { where: Identity; data: Increment }) => {
      const rows = this.findIncidents(where);
      for (const row of rows) row.count += data.count.increment;
      return { count: rows.length };
    },
    findUnique: async ({ where }: { where: Identity }) => {
      const [found] = this.findIncidents(where);
      return found === undefined ? null : { ...found };
    },
    update: async ({ where, data }: { where: { id: string }; data: Partial<FakeIncident> }) => {
      const row = this.incidents.find(({ id }) => id === where.id);
      if (row) Object.assign(row, data);
      return row;
    },
  };

  readonly incidentCounter = {
    createMany: async ({ data }: { data: FakeCounter[] }) => {
      if (this.failCounterWrites > 0) {
        this.failCounterWrites -= 1;
        throw new Error('database gone: private text');
      }
      const fresh = data.filter((row) => this.findCounters(row).length === 0);
      this.counters.push(...fresh.map((row) => ({ ...row })));
      return { count: fresh.length };
    },
    update: async ({ where, data }: { where: CounterKey; data: Increment }) => {
      const [row] = this.findCounters(where);
      if (row) row.count += data.count.increment;
      return row;
    },
  };

  $transaction<T>(work: (transaction: this) => Promise<T>): Promise<T> {
    const run = this.queue.then(() => this.runOrRollBack(work));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async runOrRollBack<T>(work: (transaction: this) => Promise<T>): Promise<T> {
    const before = structuredClone([this.events, this.incidents, this.counters] as const);
    try {
      return await work(this);
    } catch (error) {
      [this.events, this.incidents, this.counters] = before;
      throw error;
    }
  }
}
