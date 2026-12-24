import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  IncidentChallengeOutcome,
  IncidentNonceOutcome,
} from '../../incidents/enums/incident-decision.enum';
import { sha256Hex } from '../../incidents/utilities/incident-signature.utility';
import { IncidentNonceRepository } from '../repositories/incident-nonce.repository';
import { asRedis, FakeRedis, never, settingsWith } from './support/incident-guard.helper';

const input = { keyId: 'key-a', nonce: 'nonce-1', bodySha256: sha256Hex('body one') };

async function make(values: Record<string, number> = {}) {
  const redis = new FakeRedis();
  const repository = new IncidentNonceRepository(asRedis(redis), await settingsWith(values));
  return { redis, repository };
}

describe('IncidentNonceRepository', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('claims a nonce once, knows a retry, and refuses other bytes under the same nonce', async () => {
    const { repository } = await make();
    expect(await repository.claim(input)).toEqual({ outcome: IncidentNonceOutcome.CLAIMED });
    expect(await repository.claim(input)).toEqual({ outcome: IncidentNonceOutcome.SAME_BODY });
    expect(await repository.claim({ ...input, bodySha256: sha256Hex('body two') })).toEqual({
      outcome: IncidentNonceOutcome.REUSED,
    });
  });

  it('keeps the nonces of two keys apart', async () => {
    const { repository } = await make();
    await repository.claim(input);
    expect(await repository.claim({ ...input, keyId: 'key-b' })).toEqual({
      outcome: IncidentNonceOutcome.CLAIMED,
    });
  });

  it('lets exactly one of many racing requests claim a nonce', async () => {
    const { repository } = await make();
    const decisions = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        repository.claim({ ...input, bodySha256: sha256Hex(`body ${String(index)}`) }),
      ),
    );
    const count = (outcome: IncidentNonceOutcome) =>
      decisions.filter((decision) => decision.outcome === outcome).length;
    expect(count(IncidentNonceOutcome.CLAIMED)).toBe(1);
    expect(count(IncidentNonceOutcome.REUSED)).toBe(19);
  });

  it('remembers a nonce longer than its batch can stay fresh, whatever the settings say', async () => {
    const { repository, redis } = await make({
      'incident.nonceTtlSeconds': 600,
      'incident.signatureSkewSeconds': 300,
    });
    await repository.claim(input);
    expect([...redis.ttls.values()]).toEqual([601]);
  });

  it.each([
    ['down', { setNxEx: vi.fn().mockRejectedValue(new Error('ECONNREFUSED')) }],
    ['slow', { setNxEx: () => never<boolean>() }],
    [
      'answering garbage',
      { setNxEx: vi.fn().mockResolvedValue('?'), get: vi.fn().mockResolvedValue('?') },
    ],
    [
      'forgetting the value it says exists',
      { setNxEx: vi.fn().mockResolvedValue(false), get: vi.fn().mockResolvedValue(null) },
    ],
  ])('refuses a nonce when Redis is %s', async (_name, redis) => {
    const repository = new IncidentNonceRepository(
      asRedis(redis),
      await settingsWith({ 'incident.limiterTimeoutMs': 50 }),
    );
    expect(await repository.claim(input)).toEqual({ outcome: IncidentNonceOutcome.UNAVAILABLE });
  });

  async function issue(repository: IncidentNonceRepository, userId: string): Promise<string> {
    const issued = await repository.issueChallenge(userId);
    if (issued === null) throw new Error('expected a challenge');
    return issued.challenge;
  }

  it('gives a challenge that works once', async () => {
    const { repository } = await make();
    const challenge = await issue(repository, 'user-a');
    expect(await repository.consumeChallenge('user-a', challenge)).toBe(
      IncidentChallengeOutcome.CONSUMED,
    );
    expect(await repository.consumeChallenge('user-a', challenge)).toBe(
      IncidentChallengeOutcome.UNKNOWN,
    );
  });

  it('lets one of two racing requests use a challenge', async () => {
    const { repository } = await make();
    const challenge = await issue(repository, 'user-a');
    const outcomes = await Promise.all([
      repository.consumeChallenge('user-a', challenge),
      repository.consumeChallenge('user-a', challenge),
    ]);
    expect(outcomes.filter((one) => one === IncidentChallengeOutcome.CONSUMED)).toHaveLength(1);
  });

  it('refuses the challenge of another account and leaves it usable by its owner', async () => {
    const { repository } = await make();
    const challenge = await issue(repository, 'user-a');
    expect(await repository.consumeChallenge('user-b', challenge)).toBe(
      IncidentChallengeOutcome.UNKNOWN,
    );
    expect(await repository.consumeChallenge('user-a', challenge)).toBe(
      IncidentChallengeOutcome.CONSUMED,
    );
  });

  it('burns the live challenge on a wrong guess', async () => {
    const { repository } = await make();
    const challenge = await issue(repository, 'user-a');
    await repository.consumeChallenge('user-a', 'a wrong guess');
    expect(await repository.consumeChallenge('user-a', challenge)).toBe(
      IncidentChallengeOutcome.UNKNOWN,
    );
  });

  it('refuses an expired challenge', async () => {
    vi.useFakeTimers();
    const { repository } = await make({ 'incident.challengeTtlSeconds': 60 });
    const challenge = await issue(repository, 'user-a');
    vi.setSystemTime(Date.now() + 61_000);
    expect(await repository.consumeChallenge('user-a', challenge)).toBe(
      IncidentChallengeOutcome.UNKNOWN,
    );
  });

  it('keeps one challenge per account and never the challenge itself', async () => {
    const { repository, redis } = await make();
    await issue(repository, 'user-a');
    const latest = await issue(repository, 'user-a');
    expect(redis.store.size).toBe(1);
    expect(JSON.stringify([...redis.store])).not.toContain(latest);
  });

  it.each([
    ['down', vi.fn().mockRejectedValue(new Error('ECONNREFUSED'))],
    ['slow', () => never<string>()],
    ['answering garbage', vi.fn().mockResolvedValue('?')],
  ])('refuses a challenge when Redis is %s', async (_name, getDel) => {
    const repository = new IncidentNonceRepository(
      asRedis({ getDel }),
      await settingsWith({ 'incident.limiterTimeoutMs': 50 }),
    );
    expect(await repository.consumeChallenge('user-a', 'challenge')).toBe(
      IncidentChallengeOutcome.UNAVAILABLE,
    );
  });

  it('issues nothing when the challenge cannot be stored', async () => {
    const repository = new IncidentNonceRepository(
      asRedis({ set: vi.fn().mockRejectedValue(new Error('READONLY')) }),
      await settingsWith(),
    );
    expect(await repository.issueChallenge('user-a')).toBeNull();
  });
});
