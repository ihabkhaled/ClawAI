/** Reads what the signals recorded since one moment. Every list is capped. */
import type { Document } from 'mongodb';
import { WATCHDOG_EVENTS_COLLECTION } from '../shared/mongo-client';
import {
  AUTH_FEED_STATE_ID,
  OUTBOUND_DESTINATIONS_COLLECTION,
  RESPONSE_SCAN_STATE_ID,
  SESSION_CHANGES_COLLECTION,
  SIGNAL_KINDS,
  SIGNAL_STATE_COLLECTION,
  SIGN_INS_COLLECTION,
  TRAFFIC_ROLLUPS_COLLECTION,
} from './signals.constants';
import { getSignalsCollection } from './signals-collections';
import type { AuthFeedState, SignInDocument } from './accounts/auth-activity.store';
import type { SessionChange } from './accounts/session-watch';
import type { OutboundDestination } from './outbound/outbound-store';
import type {
  SignalAccount,
  SignalDecoyHit,
  SignalOutbound,
  SignalSecretLeak,
  SignalSessionChange,
  SignalsData,
  SignalsReaderPort,
} from './signals-overview.types';

const LIST_LIMIT = 50;
const TOP_LIMIT = 20;
const HOUR_MS = 3_600_000;

interface EventDocument {
  source: string;
  detectedAt: string;
  rawEvidence: { evidence?: Record<string, unknown> };
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const iso = (value: unknown): string | null => (value instanceof Date ? value.toISOString() : null);

async function eventsOfKind(kind: string, since: Date): Promise<EventDocument[]> {
  const events = await getSignalsCollection<EventDocument>(WATCHDOG_EVENTS_COLLECTION);
  return events
    .find({ 'rawEvidence.kind': kind, detectedAt: { $gte: since.toISOString() } })
    .sort({ detectedAt: -1 })
    .limit(LIST_LIMIT)
    .toArray();
}

async function readDecoys(since: Date): Promise<SignalDecoyHit[]> {
  const events = await eventsOfKind(SIGNAL_KINDS.DECOY_HIT, since);
  return events.map(({ detectedAt, source, rawEvidence }) => {
    const evidence = rawEvidence.evidence ?? {};
    return {
      at: detectedAt,
      address: source,
      method: text(evidence['method']),
      path: text(evidence['path']),
      userAgent: text(evidence['userAgent']),
    };
  });
}

async function readSecrets(since: Date): Promise<SignalSecretLeak[]> {
  const events = await eventsOfKind(SIGNAL_KINDS.SECRET_LEAKED, since);
  return events.map(({ detectedAt, rawEvidence }) => {
    const evidence = rawEvidence.evidence ?? {};
    return {
      at: detectedAt,
      shape: text(evidence['shape']),
      place: text(evidence['place']),
      where: text(evidence['where']),
      verified: evidence['verified'] === true,
    };
  });
}

async function readSessions(since: Date): Promise<SignalSessionChange[]> {
  const changes = await getSignalsCollection<SessionChange>(SESSION_CHANGES_COLLECTION);
  const rows = await changes
    .find({ at: { $gte: since } })
    .sort({ at: -1 })
    .limit(LIST_LIMIT)
    .toArray();
  const program = (browser: string | null, os: string | null): string =>
    [browser, os].filter(Boolean).join(' / ');
  return rows.map((row) => ({
    at: row.at.toISOString(),
    account: row.account,
    changes: row.changes,
    fromAddress: row.from.ipAddress,
    toAddress: row.to.ipAddress,
    fromCountry: row.from.countryCode,
    toCountry: row.to.countryCode,
    fromProgram: program(row.from.browser, row.from.os),
    toProgram: program(row.to.browser, row.to.os),
    alerted: row.alerted,
  }));
}

async function readAccounts(since: Date): Promise<SignalAccount[]> {
  const signIns = await getSignalsCollection<SignInDocument>(SIGN_INS_COLLECTION);
  const lastWhen = (ok: boolean): Document => ({
    $max: { $cond: [{ $eq: ['$ok', ok] }, '$at', null] },
  });
  const rows = await signIns
    .aggregate(
      [
        { $match: { at: { $gte: since } } },
        {
          $group: {
            _id: '$accountKey',
            account: { $last: '$account' },
            failed: { $sum: { $cond: ['$ok', 0, 1] } },
            succeeded: { $sum: { $cond: ['$ok', 1, 0] } },
            addresses: { $addToSet: '$ipAddress' },
            lastFailedAt: lastWhen(false),
            lastSucceededAt: lastWhen(true),
          },
        },
        { $sort: { failed: -1, succeeded: -1 } },
        { $limit: LIST_LIMIT },
      ],
      { allowDiskUse: true },
    )
    .toArray();
  return rows.map((row) => ({
    account: text(row['account']),
    failed: Number(row['failed']),
    succeeded: Number(row['succeeded']),
    addresses: Array.isArray(row['addresses']) ? row['addresses'].length : 0,
    lastFailedAt: iso(row['lastFailedAt']),
    lastSucceededAt: iso(row['lastSucceededAt']),
  }));
}

/** Sums the rollup rows of one type by `fields`, biggest first. */
async function sumRollups(
  match: Document,
  fields: readonly string[],
  limit: number,
): Promise<Document[]> {
  const rollups = await getSignalsCollection(TRAFFIC_ROLLUPS_COLLECTION);
  return rollups
    .aggregate(
      [
        { $match: match },
        {
          $group: {
            _id: Object.fromEntries(fields.map((field) => [field, `$${field}`])),
            count: { $sum: '$count' },
          },
        },
        { $sort: { count: -1 } },
        { $limit: limit },
      ],
      { allowDiskUse: true },
    )
    .toArray()
    .then((rows) => rows.map((row) => ({ ...(row['_id'] as Document), count: row['count'] })));
}

async function readTraffic(since: Date): Promise<Pick<SignalsData, 'rateLimits' | 'bots'>> {
  // Rows are stamped with the start of their hour.
  const hour = { $gte: new Date(since.getTime() - (since.getTime() % HOUR_MS)) };
  const limited = { type: 'rate-limit', hour };
  const bot = { type: 'bot', hour };
  const suspect = { ...bot, group: { $in: ['fake-crawler', 'automation'] } };
  const [budgets, addresses, classes, names, bots] = await Promise.all([
    sumRollups(limited, ['group', 'name'], LIST_LIMIT),
    sumRollups(limited, ['address', 'group'], TOP_LIMIT),
    sumRollups(bot, ['group'], LIST_LIMIT),
    sumRollups({ ...bot, group: { $ne: 'browser' } }, ['group', 'name'], TOP_LIMIT),
    sumRollups(suspect, ['address', 'group', 'name'], TOP_LIMIT),
  ]);
  const count = (row: Document): number => Number(row['count']);
  return {
    rateLimits: {
      budgets: budgets.map((row) => ({
        budget: text(row['group']),
        layer: text(row['name']),
        count: count(row),
      })),
      addresses: addresses.map((row) => ({
        address: text(row['address']),
        budget: text(row['group']),
        count: count(row),
      })),
    },
    bots: {
      classes: classes.map((row) => ({
        botClass: text(row['group']),
        name: '',
        count: count(row),
      })),
      names: names.map((row) => ({
        botClass: text(row['group']),
        name: text(row['name']),
        count: count(row),
      })),
      addresses: bots.map((row) => ({
        address: text(row['address']),
        botClass: text(row['group']),
        name: text(row['name']),
        count: count(row),
      })),
    },
  };
}

async function readOutbound(since: Date): Promise<SignalOutbound[]> {
  const destinations = await getSignalsCollection<OutboundDestination>(
    OUTBOUND_DESTINATIONS_COLLECTION,
  );
  const rows = await destinations
    .find({ firstSeenAt: { $gte: since } })
    .sort({ firstSeenAt: -1 })
    .limit(LIST_LIMIT)
    .toArray();
  return rows.map((row) => ({
    at: row.firstSeenAt.toISOString(),
    containerName: row.containerName,
    remoteAddress: row.remoteAddress,
    remotePort: row.remotePort,
    attackAddress: row.afterAttack?.address ?? null,
    attackRequest: row.afterAttack ? `${row.afterAttack.method} ${row.afterAttack.path}` : null,
  }));
}

async function readStates(): Promise<Pick<SignalsData, 'signInFeed' | 'responseScan'>> {
  const states = await getSignalsCollection<{ _id: string } & Record<string, unknown>>(
    SIGNAL_STATE_COLLECTION,
  );
  const [feed, scan] = await Promise.all([
    states.findOne({ _id: AUTH_FEED_STATE_ID }),
    states.findOne({ _id: RESPONSE_SCAN_STATE_ID }),
  ]);
  const feedState = feed as unknown as AuthFeedState | null;
  const lastRunAt = iso(scan?.['lastRunAt']);
  return {
    signInFeed: {
      lastSuccessAt: iso(feedState?.lastSuccessAt),
      error: feedState?.error ?? null,
    },
    responseScan: lastRunAt === null ? null : { lastRunAt, checked: Number(scan?.['checked']) },
  };
}

export class MongoSignalsReader implements SignalsReaderPort {
  async read(since: Date): Promise<SignalsData> {
    const [decoys, sessions, accounts, secrets, traffic, outbound, states] = await Promise.all([
      readDecoys(since),
      readSessions(since),
      readAccounts(since),
      readSecrets(since),
      readTraffic(since),
      readOutbound(since),
      readStates(),
    ]);
    return { decoys, sessions, accounts, secrets, ...traffic, outbound, ...states };
  }
}
