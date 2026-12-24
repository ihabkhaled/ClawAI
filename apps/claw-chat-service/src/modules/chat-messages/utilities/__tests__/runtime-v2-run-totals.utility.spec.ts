import {
  runTotalsMetadata,
  stepRecordOf,
  totalsFromStepRecords,
} from '../runtime-v2-run-totals.utility';
import {
  currentStepScope,
  nextStepField,
  runWithStepScope,
} from '../runtime-v2-step-scope.utility';

describe('stepRecordOf', () => {
  it('keeps the three token counts of one model call', () => {
    expect(
      stepRecordOf({ inputTokens: 70_000, outputTokens: 120, cachedPromptTokens: 60_000 }),
    ).toBe('[70000,120,60000]');
  });

  it('counts a call that reported nothing as a step with no tokens', () => {
    expect(stepRecordOf({})).toBe('[0,0,0]');
  });

  it.each([-1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 2])('reads %s as no tokens', (bad) => {
    expect(stepRecordOf({ inputTokens: bad, outputTokens: 5 })).toBe('[0,5,0]');
  });
});

describe('totalsFromStepRecords', () => {
  it('adds every step of the run', () => {
    expect(totalsFromStepRecords(['[100,10,0]', '[200,20,150]', '[300,30,250]'])).toEqual({
      steps: 3,
      inputTokens: 600,
      outputTokens: 60,
      cachedInputTokens: 400,
    });
  });

  it('skips a record that is not three clean counts instead of guessing', () => {
    expect(
      totalsFromStepRecords(['[100,10,0]', 'not json', '[1,2]', '[-1,2,3]', '[1.5,2,3]']),
    ).toEqual({ steps: 1, inputTokens: 100, outputTokens: 10, cachedInputTokens: 0 });
  });

  it('is null for a run with no recorded step', () => {
    expect(totalsFromStepRecords([])).toBeNull();
  });
});

describe('runTotalsMetadata', () => {
  it('says nothing for a one-step run: the last step already is the whole run', () => {
    expect(
      runTotalsMetadata({ steps: 1, inputTokens: 5, outputTokens: 1, cachedInputTokens: 0 }),
    ).toEqual({});
    expect(runTotalsMetadata(null)).toEqual({});
  });

  it('carries the totals of a run of several steps, cached only when some step had it', () => {
    expect(
      runTotalsMetadata({ steps: 3, inputTokens: 600, outputTokens: 60, cachedInputTokens: 0 }),
    ).toEqual({ runTotals: { steps: 3, inputTokens: 600, outputTokens: 60 } });
    expect(
      runTotalsMetadata({ steps: 2, inputTokens: 300, outputTokens: 30, cachedInputTokens: 250 }),
    ).toEqual({
      runTotals: { steps: 2, inputTokens: 300, outputTokens: 30, cachedInputTokens: 250 },
    });
  });

  it('never carries a provider, a model, a rate or a cost', () => {
    const keys = Object.keys(
      runTotalsMetadata({ steps: 2, inputTokens: 1, outputTokens: 1, cachedInputTokens: 1 })
        .runTotals ?? {},
    );
    expect(keys.sort()).toEqual(['cachedInputTokens', 'inputTokens', 'outputTokens', 'steps']);
  });
});

describe('step scope', () => {
  it('has no scope outside a turn', () => {
    expect(currentStepScope()).toBeUndefined();
  });

  it('numbers the calls of one turn the same way every time the turn runs', async () => {
    const fieldsOfOneRun = (): Promise<string[]> =>
      runWithStepScope('result-key-1', async () => {
        const scope = currentStepScope();
        if (scope === undefined) throw new Error('no scope');
        return [nextStepField(scope), nextStepField(scope)];
      });

    const first = await fieldsOfOneRun();
    const redelivered = await fieldsOfOneRun();

    expect(first).toEqual(['result-key-1:1', 'result-key-1:2']);
    expect(redelivered).toEqual(first);
  });
});
