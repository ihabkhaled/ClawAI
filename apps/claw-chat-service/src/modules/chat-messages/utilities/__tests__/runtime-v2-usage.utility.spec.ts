import { buildRuntimeV2UsageEvent } from '../runtime-v2-usage.utility';

describe('buildRuntimeV2UsageEvent', () => {
  it('builds a run.usage event whose only payload key is costMicros', () => {
    const event = buildRuntimeV2UsageEvent({ costMicros: 21_000 });
    expect(event).toEqual({ type: 'run.usage', payload: { costMicros: 21_000 } });
    // Nothing that could carry provider cost or margin may ride beside it.
    expect(Object.keys(event?.payload ?? {})).toEqual(['costMicros']);
  });

  it('keeps zero, a real cost', () => {
    expect(buildRuntimeV2UsageEvent({ costMicros: 0 })).toEqual({
      type: 'run.usage',
      payload: { costMicros: 0 },
    });
  });

  it.each([1.5, -1, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 2])(
    'publishes nothing for %s rather than a rounded guess',
    (costMicros) => {
      expect(buildRuntimeV2UsageEvent({ costMicros })).toBeNull();
    },
  );

  it('carries the call tokens under turn names, never inputTokens or outputTokens', () => {
    expect(
      buildRuntimeV2UsageEvent({ inputTokens: 1200, outputTokens: 40, cachedInputTokens: 1000 }),
    ).toEqual({
      type: 'run.usage',
      payload: { turnInputTokens: 1200, turnOutputTokens: 40, turnCachedInputTokens: 1000 },
    });
  });

  it('leaves out a number that is not a clean count and keeps the rest', () => {
    expect(buildRuntimeV2UsageEvent({ costMicros: 1.5, outputTokens: 7 })).toEqual({
      type: 'run.usage',
      payload: { turnOutputTokens: 7 },
    });
  });
});
