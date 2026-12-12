import { buildReserveArgv } from '../quota-reservation.utility';
import { type QuotaLimits, type WeightedReservationInput } from '../../types/quota.types';

const NOW = new Date('2026-07-15T12:00:00.000Z');

const limits: QuotaLimits = {
  dailyWeightedTokens: 50_000,
  weeklyWeightedTokens: 250_000,
  monthlyWeightedTokens: null,
  monthlyProviderCostMicroUsd: 750_000n,
  maxConcurrentRequests: 3,
  dailyChats: 0,
  dailyMessages: 100,
  creditGrantMicroUsd: 40_000n,
  creditPurchasedMicroUsd: null,
};

const input: WeightedReservationInput = {
  userId: 'u1',
  planId: 'p1',
  requestId: 'req-1',
  provider: 'OPENAI',
  model: 'gpt-4o',
  workflow: 'chat',
  estimatedWeightedTokens: 1000,
  estimatedCostMicroUsd: 2000n,
  chatsDelta: 1,
  messagesDelta: 2,
  concurrencyDelta: 1,
  billingPeriodKey: null,
  isPayg: true,
  creditGrantMicroUsd: 300n,
  creditPurchasedMicroUsd: 400n,
};

const TTLS = { concurrencySlotSeconds: 4500, creditHoldSeconds: 2100 };

describe('buildReserveArgv', () => {
  const argv = buildReserveArgv(limits, input, NOW, TTLS);

  it('keeps the 21 positions the Lua script reads', () => {
    expect(argv).toHaveLength(21);
  });

  it('carries the given lifetimes at ARGV 15 and 20', () => {
    expect(argv[14]).toBe('4500');
    expect(argv[19]).toBe('2100');
  });

  it('leaves every other position as before', () => {
    // 1-based ARGV: limits 1-7, amounts 8-11, period ttls 12-14, credit limits 16-17,
    // credit amounts 18-19, concurrency amount 21.
    expect(argv.slice(0, 11)).toEqual([
      '50000',
      '250000',
      '-1',
      '750000',
      '3',
      '0',
      '100',
      '1000',
      '2000',
      '1',
      '2',
    ]);
    const secondsLeftInDay = 12 * 3600;
    expect(Number(argv[11])).toBe(secondsLeftInDay);
    expect(Number(argv[12])).toBeGreaterThan(secondsLeftInDay);
    expect(Number(argv[13])).toBeGreaterThan(Number(argv[12]));
    expect(argv.slice(15, 19)).toEqual(['40000', '-1', '300', '400']);
    expect(argv[20]).toBe('1');
  });

  it('is pure: the same input gives the same list', () => {
    expect(buildReserveArgv(limits, input, NOW, TTLS)).toEqual(argv);
  });
});
