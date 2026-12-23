import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  IncidentBudgetOutcome,
  IncidentBudgetScope,
} from '../../incidents/enums/incident-decision.enum';
import type { IncidentRequestBudgetInput } from '../../incidents/types/incident-decision.types';
import { createSettingsReader } from '../../tunable-settings/__tests__/support/settings-reader.helper';
import { IncidentBudgetRepository } from '../repositories/incident-budget.repository';
import { asRedis, FakeRedis, never, settingsWith } from './support/incident-guard.helper';

const request: IncidentRequestBudgetInput = {
  address: '203.0.113.7',
  userId: 'user-a',
  installationId: 'install-a',
  keyId: 'key-a',
  isNewAccount: false,
};

async function make(values: Record<string, number> = {}) {
  const redis = new FakeRedis();
  const repository = new IncidentBudgetRepository(asRedis(redis), await settingsWith(values));
  return { redis, repository };
}

describe('IncidentBudgetRepository', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('allows a caller under every limit', async () => {
    const { repository } = await make();
    expect(await repository.consumeRequest(request)).toEqual({
      outcome: IncidentBudgetOutcome.ALLOWED,
    });
  });

  it.each([
    ['incident.requestsPerAccount', IncidentBudgetScope.LOOKUP_ACCOUNT],
    ['incident.requestsPerAddress', IncidentBudgetScope.LOOKUP_ADDRESS],
  ])('charges a lookup before the key is read, and refuses above %s', async (key, scope) => {
    const { repository } = await make({ [key]: 1 });
    const input = { address: request.address, userId: request.userId };
    expect((await repository.consumeLookup(input)).outcome).toBe(IncidentBudgetOutcome.ALLOWED);
    expect(await repository.consumeLookup(input)).toMatchObject({
      outcome: IncidentBudgetOutcome.EXCEEDED,
      scope,
    });
  });

  it.each([
    ['incident.requestsPerKey', IncidentBudgetScope.KEY, {}],
    ['incident.requestsPerInstallation', IncidentBudgetScope.INSTALLATION, {}],
    ['incident.requestsPerAccount', IncidentBudgetScope.ACCOUNT, {}],
    ['incident.requestsPerNewAccount', IncidentBudgetScope.NEW_ACCOUNT, { isNewAccount: true }],
    ['incident.requestsPerAddress', IncidentBudgetScope.ADDRESS, {}],
    ['incident.requestsGlobal', IncidentBudgetScope.GLOBAL, {}],
  ])('refuses above %s and names the scope', async (key, scope, change) => {
    const { repository } = await make({ [key]: 1 });
    const input = { ...request, ...change };
    expect((await repository.consumeRequest(input)).outcome).toBe(IncidentBudgetOutcome.ALLOWED);
    expect(await repository.consumeRequest(input)).toMatchObject({
      outcome: IncidentBudgetOutcome.EXCEEDED,
      scope,
    });
  });

  it('keeps the account limit when the address, the installation and the key all rotate', async () => {
    const { repository } = await make({ 'incident.requestsPerAccount': 3 });
    const outcomes: IncidentBudgetOutcome[] = [];
    for (let index = 0; index < 5; index += 1) {
      const decision = await repository.consumeRequest({
        ...request,
        address: `198.51.100.${String(index)}`,
        installationId: `install-${String(index)}`,
        keyId: `key-${String(index)}`,
      });
      outcomes.push(decision.outcome);
    }
    expect(outcomes.filter((one) => one === IncidentBudgetOutcome.ALLOWED)).toHaveLength(3);
  });

  it('does not let a refused caller spend the shared address or global budget', async () => {
    const { repository } = await make({
      'incident.requestsPerKey': 1,
      'incident.requestsPerAddress': 2,
      'incident.requestsGlobal': 2,
    });
    for (let index = 0; index < 20; index += 1) await repository.consumeRequest(request);
    const neighbour = { ...request, userId: 'user-b', installationId: 'install-b', keyId: 'key-b' };
    expect((await repository.consumeRequest(neighbour)).outcome).toBe(
      IncidentBudgetOutcome.ALLOWED,
    );
  });

  it('counts a whole IPv6 network as one address', async () => {
    const { repository } = await make({ 'incident.requestsPerAddress': 1 });
    await repository.consumeRequest({ ...request, address: '2001:db8:1:2::1' });
    const decision = await repository.consumeRequest({
      ...request,
      address: '2001:db8:1:2:ffff::9',
      userId: 'user-b',
      keyId: 'key-b',
    });
    expect(decision).toMatchObject({ scope: IncidentBudgetScope.ADDRESS });
  });

  it('bounds Retry-After by its setting', async () => {
    const { repository } = await make({
      'incident.eventsPerAccountPerDay': 1,
      'incident.retryAfterMaxSeconds': 20,
    });
    const decision = await repository.consumeEvents({ userId: 'user-a', eventCount: 2 });
    if (decision.outcome === IncidentBudgetOutcome.ALLOWED) throw new Error('expected a refusal');
    expect(decision.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    expect(decision.retryAfterSeconds).toBeLessThanOrEqual(20);
  });

  it('charges a batch by its events, and an empty one as one', async () => {
    const { repository } = await make({ 'incident.eventsPerAccountPerDay': 10 });
    const spend = async (eventCount: number) =>
      (await repository.consumeEvents({ userId: 'user-a', eventCount })).outcome;
    expect(await spend(9)).toBe(IncidentBudgetOutcome.ALLOWED);
    expect(await spend(0)).toBe(IncidentBudgetOutcome.ALLOWED);
    expect(await spend(0)).toBe(IncidentBudgetOutcome.EXCEEDED);
  });

  it.each([-5, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    'refuses an event count of %s, which could give budget back',
    async (eventCount) => {
      const { repository, redis } = await make();
      const decision = await repository.consumeEvents({ userId: 'user-a', eventCount });
      expect(decision.outcome).toBe(IncidentBudgetOutcome.UNAVAILABLE);
      expect(redis.store.size).toBe(0);
    },
  );

  it('limits registrations by account and by address on their own', async () => {
    const { repository } = await make({ 'incident.registrationsPerHour': 1 });
    const first = { userId: 'user-a', address: '203.0.113.7' };
    expect((await repository.consumeRegistration(first)).outcome).toBe(
      IncidentBudgetOutcome.ALLOWED,
    );
    for (const next of [
      { ...first, address: '203.0.113.8' },
      { ...first, userId: 'user-b' },
    ]) {
      expect(await repository.consumeRegistration(next)).toMatchObject({
        outcome: IncidentBudgetOutcome.EXCEEDED,
        scope: IncidentBudgetScope.REGISTRATION,
      });
    }
  });

  it('puts no address and no id in a Redis key', async () => {
    const { repository, redis } = await make();
    await repository.consumeRequest(request);
    for (const key of redis.store.keys()) {
      expect(key).toMatch(/^incident:budget:[a-z_]+:[0-9a-f]{64}$/u);
    }
  });

  it('refuses when Redis is down', async () => {
    const repository = new IncidentBudgetRepository(
      asRedis({ evalScript: vi.fn().mockRejectedValue(new Error('ECONNREFUSED')) }),
      await settingsWith(),
    );
    const decisions = await Promise.all([
      repository.consumeRequest(request),
      repository.consumeEvents({ userId: 'user-a', eventCount: 1 }),
      repository.consumeRegistration({ userId: 'user-a', address: request.address }),
    ]);
    for (const decision of decisions) {
      expect(decision).toMatchObject({ outcome: IncidentBudgetOutcome.UNAVAILABLE });
    }
  });

  it('refuses when Redis is slower than the timeout', async () => {
    const repository = new IncidentBudgetRepository(
      asRedis({ evalScript: () => never<unknown>() }),
      await settingsWith({ 'incident.limiterTimeoutMs': 50 }),
    );
    expect((await repository.consumeRequest(request)).outcome).toBe(
      IncidentBudgetOutcome.UNAVAILABLE,
    );
  });

  it.each([
    ['nothing', null],
    ['text', 'OK'],
    ['a bare zero', 0],
    ['an empty list', []],
    ['the old two-number shape', [1, 60]],
    ['numbers as text', ['0', '0', '5']],
    ['fewer counters charged than asked', [0, 0, 1]],
    ['a counter that does not exist', [9, 10, 9]],
    ['a negative index', [-1, 0, 5]],
    ['not a number', [0, Number.NaN, 5]],
  ])('refuses a malformed reply: %s', async (_name, reply) => {
    const repository = new IncidentBudgetRepository(
      asRedis({ evalScript: vi.fn().mockResolvedValue(reply) }),
      await settingsWith(),
    );
    expect((await repository.consumeRequest(request)).outcome).toBe(
      IncidentBudgetOutcome.UNAVAILABLE,
    );
  });

  it('refuses while the limits have never been readable', async () => {
    const evalScript = vi.fn();
    const repository = new IncidentBudgetRepository(
      asRedis({ evalScript }),
      createSettingsReader(async () => {
        throw new Error('database down');
      }),
    );
    expect((await repository.consumeRequest(request)).outcome).toBe(
      IncidentBudgetOutcome.UNAVAILABLE,
    );
    expect(evalScript).not.toHaveBeenCalled();
  });
});
