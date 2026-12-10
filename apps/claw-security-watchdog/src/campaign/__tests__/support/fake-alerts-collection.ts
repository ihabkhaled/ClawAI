import type { WatchdogAlertRecordDocument } from '../../../alerting/types/alerting.types';

type Filter = Record<string, unknown>;

function valuesAt(document: unknown, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>(
      (value, key) => (value as Record<string, unknown> | undefined)?.[key],
      document,
    );
}

const comparable = (value: unknown): unknown => (value instanceof Date ? value.getTime() : value);

function matchesCondition(actual: unknown, condition: unknown): boolean {
  if (typeof condition !== 'object' || condition === null || condition instanceof Date) {
    return Array.isArray(actual)
      ? actual.includes(condition)
      : comparable(actual) === comparable(condition);
  }
  return Object.entries(condition).every(([operator, expected]) => {
    if (operator === '$exists') return (actual !== undefined) === expected;
    if (operator === '$ne') return actual !== expected;
    if (operator === '$in') return (expected as unknown[]).includes(actual);
    if (operator === '$nin') return !(expected as unknown[]).includes(actual);
    if (actual === undefined) return false;
    const left = comparable(actual) as number;
    const right = comparable(expected) as number;
    if (operator === '$lt') return left < right;
    if (operator === '$lte') return left <= right;
    if (operator === '$gt') return left > right;
    if (operator === '$gte') return left >= right;
    throw new Error(`unsupported operator ${operator}`);
  });
}

/** Only the one `$expr` the store sends: last seen (else created) at or before a time. */
function seenBy(document: WatchdogAlertRecordDocument, expression: unknown): boolean {
  const [, limit] = (expression as { $lte: [unknown, Date] }).$lte;
  return (document.lastSeenAt ?? document.createdAt).getTime() <= limit.getTime();
}

function matches(document: WatchdogAlertRecordDocument, filter: Filter): boolean {
  return Object.entries(filter).every(([key, condition]) => {
    const branches = (): boolean =>
      (condition as Filter[]).some((branch) => matches(document, branch));
    if (key === '$or') return branches();
    if (key === '$nor') return !branches();
    if (key === '$expr') return seenBy(document, condition);
    return matchesCondition(valuesAt(document, key), condition);
  });
}

/** The part of a Mongo collection `WatchdogAlertStore` uses to record events, in memory. */
export class FakeAlertsCollection {
  readonly documents: WatchdogAlertRecordDocument[] = [];

  async insertOne(document: WatchdogAlertRecordDocument): Promise<void> {
    if (this.documents.some((other) => other.findingId === document.findingId)) {
      throw Object.assign(new Error('duplicate key'), { code: 11_000 });
    }
    this.documents.push(structuredClone(document));
  }

  async findOne(filter: Filter): Promise<WatchdogAlertRecordDocument | null> {
    return this.documents.find((document) => matches(document, filter)) ?? null;
  }

  find(filter: Filter): {
    sort: () => { limit: (n: number) => { toArray: () => Promise<WatchdogAlertRecordDocument[]> } };
    toArray: () => Promise<WatchdogAlertRecordDocument[]>;
  } {
    const found = this.documents
      .filter((document) => matches(document, filter))
      .sort((a, b) => (b.lastSeenAt?.getTime() ?? 0) - (a.lastSeenAt?.getTime() ?? 0));
    return {
      sort: () => ({
        limit: (n: number) => ({ toArray: async () => structuredClone(found.slice(0, n)) }),
      }),
      toArray: async () => structuredClone(found),
    };
  }

  async updateMany(
    filter: Filter,
    update: { $set: Partial<WatchdogAlertRecordDocument> },
  ): Promise<{ modifiedCount: number }> {
    const found = this.documents.filter((document) => matches(document, filter));
    for (const document of found) Object.assign(document, structuredClone(update.$set));
    return { modifiedCount: found.length };
  }

  async updateOne(
    filter: Filter,
    update: { $set: Partial<WatchdogAlertRecordDocument> },
  ): Promise<{ matchedCount: number }> {
    const document = await this.findOne(filter);
    if (document === null) return { matchedCount: 0 };
    Object.assign(document, structuredClone(update.$set));
    return { matchedCount: 1 };
  }

  async findOneAndUpdate(
    filter: Filter,
    update: { $set: Partial<WatchdogAlertRecordDocument>; $inc?: Record<string, number> },
  ): Promise<WatchdogAlertRecordDocument | null> {
    const document = await this.findOne(filter);
    if (document === null) return null;
    const before = structuredClone(document);
    Object.assign(document, update.$set);
    // The per-path alert increments; the claim for an email sets and wants the new document.
    if (update.$inc === undefined) return structuredClone(document);
    document.occurrenceCount = (before.occurrenceCount ?? 1) + 1;
    return before;
  }
}
