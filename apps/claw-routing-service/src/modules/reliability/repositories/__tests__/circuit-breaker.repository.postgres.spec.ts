import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { CircuitBreakerState } from '../../../../common/enums';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { CircuitBreakerRepository } from '../circuit-breaker.repository';

describe.skipIf(!specDatabaseUrl)('CircuitBreakerRepository on PostgreSQL', () => {
  let repository: CircuitBreakerRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    repository = new CircuitBreakerRepository(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  it('keeps one breaker per scope through its transitions', async () => {
    const scope = randomUUID();
    const openedAt = new Date('2026-05-06T07:08:09.000Z');
    expect(await repository.findByScope(scope)).toBeNull();

    const opened = await repository.upsert(scope, CircuitBreakerState.OPEN, 5, openedAt);
    const closed = await repository.upsert(scope, CircuitBreakerState.CLOSED, 0, null);

    expect(opened).toMatchObject({ state: CircuitBreakerState.OPEN, failureCount: 5, openedAt });
    expect(closed).toMatchObject({ id: opened.id, failureCount: 0, openedAt: null });
    expect(await repository.findByScope(scope)).toEqual(closed);
    expect((await repository.listAll()).map((row) => row.scope)).toContain(scope);
  });
});
