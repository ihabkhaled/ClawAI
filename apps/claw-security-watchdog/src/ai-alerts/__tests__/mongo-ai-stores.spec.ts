import { MongoServerError } from 'mongodb';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  MongoAiAnalysisStore,
  MongoAiCallThrottle,
  MongoAiSettingsStore,
} from '../mongo-ai-stores';

type Stored = Record<string, unknown>;
type Clause = Record<string, unknown>;

const { collections } = vi.hoisted(() => ({
  collections: new Map<string, Map<string, Record<string, unknown>>>(),
}));

function valueAt(document: Stored, path: string): unknown {
  let value: unknown = document;
  for (const key of path.split('.')) {
    value = value === undefined ? undefined : new Map(Object.entries(value as Stored)).get(key);
  }
  return value;
}

/** Only what the throttle's filter uses: $and, $or, $exists and $lte. */
function matches(document: Stored, filter: Clause): boolean {
  return Object.entries(filter).every(([key, expected]) => {
    if (key === '$and') return (expected as Clause[]).every((part) => matches(document, part));
    if (key === '$or') return (expected as Clause[]).some((part) => matches(document, part));
    const value = valueAt(document, key);
    if (key === '_id') return value === expected;
    const condition = expected as { $exists?: boolean; $lte?: Date };
    if (condition.$exists === false) return value === undefined;
    return value instanceof Date && condition.$lte !== undefined && value <= condition.$lte;
  });
}

vi.mock('../../shared/mongo-client', () => ({
  getDatabase: async () => ({
    collection: (name: string) => {
      const documents = collections.get(name) ?? new Map<string, Stored>();
      collections.set(name, documents);
      return {
        findOne: async ({ _id }: { _id: string }) => documents.get(_id) ?? null,
        // Synchronous from match to write, as one document update is in Mongo.
        updateOne: async (
          filter: Clause & { _id: string },
          update: { $push: { recentCalls: { $each: Date[]; $slice: number } } },
        ) => {
          const existing = documents.get(filter._id);
          if (existing !== undefined && !matches(existing, filter)) {
            throw new MongoServerError({ message: 'duplicate key', code: 11_000 });
          }
          const { $each, $slice } = update.$push.recentCalls;
          const before = (existing?.['recentCalls'] ?? []) as Date[];
          const recentCalls = [...before, ...$each]
            .sort((a, b) => b.getTime() - a.getTime())
            .slice(0, $slice);
          documents.set(filter._id, { _id: filter._id, recentCalls });
        },
      };
    },
  }),
}));

const at = (seconds: number): Date => new Date(Date.UTC(2026, 11, 11, 12, 0, seconds));

describe('MongoAiCallThrottle', () => {
  beforeEach(() => {
    collections.clear();
  });

  it('allows 3 calls a minute, also when asked all at once', async () => {
    const throttle = new MongoAiCallThrottle();
    await throttle.take(at(0));
    const rest = await Promise.all([1, 2, 3, 4, 5].map((second) => throttle.take(at(second))));
    expect(rest.filter(Boolean)).toHaveLength(2);
    expect(await throttle.take(at(59))).toBe(false);
    expect(await throttle.take(at(61))).toBe(true);
  });

  it('allows 30 calls an hour', async () => {
    const throttle = new MongoAiCallThrottle();
    for (let call = 0; call < 30; call += 1) expect(await throttle.take(at(call * 25))).toBe(true);
    expect(await throttle.take(at(1_000))).toBe(false);
    expect(await throttle.callsLastHour(at(1_000))).toBe(30);
    expect(await throttle.take(at(3_601))).toBe(true);
    expect(await throttle.callsLastHour(at(3_601))).toBe(30);
  });

  it('keeps its count across a restart', async () => {
    const before = new MongoAiCallThrottle();
    for (const second of [0, 1, 2]) await before.take(at(second));
    expect(await new MongoAiCallThrottle().take(at(3))).toBe(false);
  });

  it('starts at zero', async () => {
    expect(await new MongoAiCallThrottle().callsLastHour(at(0))).toBe(0);
  });
});

describe('documents written before ADR-290', () => {
  beforeEach(() => {
    collections.clear();
  });

  const old = {
    _id: 'alert-analysis',
    enabled: true,
    provider: 'OPENAI',
    model: 'gpt-5.4-mini',
    dailyCapUsd: 0.5,
    inputUsdPerMillion: 1,
    outputUsdPerMillion: 5,
    enabledAt: at(0),
    updatedAt: at(0),
    updatedByUserId: 'admin-1',
  };

  it('reads old settings without their money fields', async () => {
    collections.set('watchdog_ai_settings', new Map([[old._id, old]]));
    expect(await new MongoAiSettingsStore().get()).toEqual({
      enabled: true,
      provider: 'OPENAI',
      model: 'gpt-5.4-mini',
      enabledAt: at(0),
      updatedAt: at(0),
      updatedByUserId: 'admin-1',
    });
  });

  it.each([{ provider: 'CUSTOM_OPENAI_COMPATIBLE' }, { provider: 'OPENAI&x=1' }, { model: 'a b' }])(
    'stays off when the stored row is not one the API would accept %#',
    async (bad) => {
      collections.set('watchdog_ai_settings', new Map([[old._id, { ...old, ...bad }]]));
      expect((await new MongoAiSettingsStore().get()).enabled).toBe(false);
    },
  );

  it('reads an old analysis without its cost', async () => {
    const analysis = {
      alertId: 'a',
      status: 'done',
      verdict: null,
      failure: null,
      model: 'gpt-5.4-mini',
      requestedByUserId: 'admin-1',
      createdAt: at(0),
    };
    collections.set(
      'watchdog_ai_analyses',
      new Map([['a', { _id: 'a', ...analysis, costMicroUsd: 900 }]]),
    );
    expect(await new MongoAiAnalysisStore().get('a')).toEqual(analysis);
  });
});
