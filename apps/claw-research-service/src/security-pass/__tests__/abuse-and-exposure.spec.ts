import { describe, expect, it, vi } from 'vitest';

import {
  internalCancelDeepJobSchema,
  internalStartDeepJobSchema,
  startDeepJobSchema,
} from '../../modules/deep-research/dto/deep-job.dto';
import { pageStartRequestOf } from '../../modules/deep-research/utilities/deep-job-start-request.utility';
import { SearchProviderService } from '../../modules/search/services/search-provider.service';

/**
 * Security pass (rule 69), threats 3 and 5: nothing the client sends may choose who the job belongs to, what it
 * costs, whether the person agreed, or reach a stranger's request key; text the database cannot hold or that is
 * absurdly long is refused at the door; and a research user sees no private provider rows.
 */
const topic = 'How do heat pumps compare with gas boilers in cold climates?';

describe('start body (mass assignment, consent, odd text)', () => {
  it.each([
    ['userId', { userId: 'victim' }],
    ['billing', { billing: 'EXEMPT' }],
    ['size', { size: 'LARGE' }],
    ['status', { status: 'COMPLETED' }],
    ['priceMicroUsd', { priceMicroUsd: 0 }],
    ['origin', { origin: 'CHAT' }],
    ['idempotencyKey', { idempotencyKey: 'chat:abc' }],
    ['plan', { planSlug: 'max' }],
  ])('the page body refuses %s', (_name, extra) => {
    expect(startDeepJobSchema.safeParse({ topic, ...extra }).success).toBe(false);
  });

  it('the internal body refuses a plan, a price or a billing kind', () => {
    const base = {
      userId: 'u1',
      threadId: 't1',
      userMessageId: 'm1',
      topic,
      model: { provider: 'p', model: 'm' },
    };
    for (const extra of [{ billing: 'EXEMPT' }, { priceMicroUsd: 0 }, { size: 'LARGE' }]) {
      expect(internalStartDeepJobSchema.safeParse({ ...base, ...extra }).success).toBe(false);
    }
    expect(internalCancelDeepJobSchema.safeParse({ userId: 'u1', extra: 1 }).success).toBe(false);
  });

  it('a key chosen by the client can only reach the caller own keys', () => {
    const request = pageStartRequestOf('attacker', {
      topic,
      requestKey: 'chat:victim-message-1',
    } as never);
    expect(request.requestKey).toContain('attacker');
    expect(request.requestKey.startsWith('chat:')).toBe(false);
  });

  it('consent is a pair: agreeing without the price shown counts as not agreeing', () => {
    const request = pageStartRequestOf('u1', { topic, confirmedPaid: true } as never);
    expect(request.confirmedPaid && request.confirmedPriceMicroUsd === null).toBe(true);
    // The service believes `confirmedPaid` only with an equal price (admission test), so this must stay the shape.
  });

  it('text the database cannot hold, or that is huge, is refused or cleaned before storing', () => {
    expect(startDeepJobSchema.safeParse({ topic: 'x'.repeat(5_000) }).success).toBe(false);
    expect(
      startDeepJobSchema.safeParse({
        topic: 'a'.repeat(10) + '\u0000'.repeat(5),
        model: { provider: 'p', model: 'm' },
      }).success,
    ).toBe(false);

    expect(
      startDeepJobSchema.safeParse({
        topic,
        questions: Array.from({ length: 500 }, () => 'q'.repeat(30)),
      }).success,
    ).toBe(false);
    expect(startDeepJobSchema.safeParse({ topic, focus: 'f'.repeat(5_000) }).success).toBe(false);
    expect(startDeepJobSchema.safeParse({ topic, language: 'en; DROP TABLE x' }).success).toBe(
      false,
    );
    expect(
      startDeepJobSchema.safeParse({ topic, model: { provider: 'a b', model: 'm' } }).success,
    ).toBe(false);
    expect(
      startDeepJobSchema.safeParse({
        topic,
        maxQueries: 10_000,
        maxPages: 10_000,
        maxMinutes: 100_000,
      }).success,
    ).toBe(false);
  });
});

describe('what a research user can list (privacy of the provider rows)', () => {
  const row = (
    id: string,
    kind: string,
    extra: Record<string, unknown> = {},
  ): Record<string, unknown> => ({
    id,
    kind,
    name: `${kind} row`,
    enabled: true,
    status: 'ACTIVE',
    archivedAt: null,
    deepResearchOnly: false,
    purpose: 'SEARCH',
    ...extra,
  });

  it('`choices` never offers a row only a Deep research job may use', async () => {
    const repository = {
      findEnabled: vi.fn(() =>
        Promise.resolve([
          row('a', 'TAVILY'),
          row('b', 'ACTOR_RUN', { deepResearchOnly: true, purpose: 'PLATFORM_READ' }),
          row('c', 'SERPAPI', { deepResearchOnly: true }),
        ]),
      ),
    };
    const service = new SearchProviderService(
      repository as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const choices = await service.choices();
    expect(choices.map((choice) => choice.id)).toEqual(['a']);
  });
});
