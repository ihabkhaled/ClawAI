import { vi } from 'vitest';

import { PATTERN_REQUEST_BUDGET_MS } from '../../../../common/constants/policy-regex.constants';
import { CapabilityClass } from '../../../../common/enums/capability-class.enum';
import { CapabilityOperation } from '../../../../common/enums/capability-operation.enum';
import {
  evaluateRecipeExpression,
  RecipeExpressionRefusedError,
} from '../../../../common/utilities/recipe-expression.utility';
import { RecipeRunnerManager } from '../recipe-runner.manager';
import type { CapabilityApprovalManager } from '../../../agent/managers/capability-approval.manager';
import type { RecipeRepository } from '../../repositories/recipe.repository';
import type { RecipeRunRepository } from '../../repositories/recipe-run.repository';
import type { PatternBudget } from '../../../../common/types/pattern-budget.types';
import { startCpuTimer } from '../../../../__tests__/support/cpu-time.helper';

const TIMED_OUT = 'RECIPE_PATTERN_TIMED_OUT';
const SLOW_TEXT = `${'a'.repeat(60)}!`;
const SLACK_MS = 250;
const context = { params: {}, steps: {} };

function evaluate(source: string): { ms: number; outcome: unknown } {
  const cpu = startCpuTimer();
  try {
    return { outcome: evaluateRecipeExpression(source, context), ms: cpu() };
  } catch (error) {
    const outcome = error instanceof RecipeExpressionRefusedError ? error.code : error;
    return { outcome, ms: cpu() };
  }
}

describe('a slow ~= in a recipe expression', () => {
  it.each(['(a|a)*$', '(a|aa)+$', '(a*)+$', '(a{1,}){1,}$', '^(a|a?)+$'])(
    'is refused for %s, and negating it does not turn the refusal into true',
    (pattern) => {
      const text = `${'a'.repeat(80)}!`;
      for (const source of [`'${text}' ~= '${pattern}'`, `!('${text}' ~= '${pattern}')`]) {
        const { outcome, ms } = evaluate(source);
        expect(outcome).toBe(TIMED_OUT);
        expect(ms).toBeLessThan(100 + SLACK_MS);
      }
    },
  );

  it('bounds an expression that holds as many slow ~= as fit in 500 characters', () => {
    // Each of these costs close to the per-run limit by itself.
    const term = `'${'a'.repeat(23)}!'~='(a|a)*$'`;
    const source = Array.from({ length: Math.floor(500 / (term.length + 2)) }, () => term).join(
      '||',
    );

    const { outcome, ms } = evaluate(source);

    expect(outcome).toBe(TIMED_OUT);
    expect(ms).toBeLessThan(PATTERN_REQUEST_BUDGET_MS + SLACK_MS);
  });
});

type StepRow = {
  id: string;
  stepId: string;
  recipeRunId: string;
  status: string;
  errorMessage: string | null;
  metadata: unknown;
};

/** Starts a run of `count` independent steps through the real `start`. */
async function startRun(
  count: number,
  extra: Record<string, unknown>,
  propose = vi.fn().mockResolvedValue({ id: 'inv', status: 'PENDING_APPROVAL' }),
  budget?: PatternBudget,
): Promise<{ rows: StepRow[]; propose: typeof propose; ms: number; runStatus: () => string }> {
  const ids = Array.from({ length: count }, (_, index) => `s${String(index)}`);
  const dsl = {
    schemaVersion: '1',
    metadata: { title: 't' },
    steps: ids.map((id) => ({
      id,
      capabilityClass: CapabilityClass.FILESYSTEM,
      capabilityOperation: CapabilityOperation.DELETE,
      target: { path: '/tmp/x' },
      // No step waits for another: every one is ready in the first pass.
      on_success: [],
      ...extra,
    })),
  };
  const rows: StepRow[] = ids.map((id) => ({
    id: `row-${id}`,
    stepId: id,
    recipeRunId: 'run1',
    status: 'PENDING',
    errorMessage: null,
    metadata: null,
  }));
  const run = {
    id: 'run1',
    recipeId: 'r1',
    userId: 'u1',
    deviceId: 'd1',
    status: 'RUNNING',
    params: {},
    dryRun: false,
  };
  let finished: (() => void) | null = null;
  let settledCpuMs = 0;
  let cpu = startCpuTimer();
  const touch = (): void => {
    settledCpuMs = cpu();
    finished?.();
  };
  const snapshot = (): StepRow[] => rows.map((row) => ({ ...row }));
  const runRepo = {
    createRun: vi.fn().mockResolvedValue(run),
    createSteps: vi.fn().mockResolvedValue({ count }),
    findRunByIdInternal: vi.fn(() => Promise.resolve({ ...run, steps: snapshot() })),
    findStepsForRun: vi.fn(() => Promise.resolve(snapshot())),
    claimPendingStep: vi.fn((id: string) => {
      Object.assign(rows.find((row) => row.id === id) ?? {}, { status: 'RUNNING' });
      touch();
      return Promise.resolve(true);
    }),
    updateStep: vi.fn((id: string, data: Record<string, unknown>) => {
      Object.assign(rows.find((row) => row.id === id) ?? {}, data);
      touch();
      return Promise.resolve();
    }),
    updateStepMetadata: vi.fn(() => Promise.resolve(undefined)),
    updateRun: vi.fn((_id: string, data: { status: string }) => {
      Object.assign(run, data);
      return Promise.resolve(run);
    }),
  };
  const recipe = { id: 'r1', userId: 'u1', isEnabled: true, dsl };
  const manager = new RecipeRunnerManager(
    { findByIdForUser: vi.fn().mockResolvedValue(recipe) } as unknown as RecipeRepository,
    runRepo as unknown as RecipeRunRepository,
    { propose } as unknown as CapabilityApprovalManager,
  );
  const settled = new Promise<void>((resolve) => {
    finished = (): void => {
      if (rows.every((row) => row.status !== 'PENDING')) resolve();
    };
  });
  cpu = startCpuTimer();
  await manager.start('u1', 'r1', { deviceId: 'd1', params: {}, dryRun: false }, budget);
  // No wall-clock cut-off: a run that never settles fails by the test timeout.
  await settled;
  // Let anything still queued run before it is counted.
  await new Promise((resolve) => setImmediate(resolve));
  return { rows, propose, ms: settledCpuMs, runStatus: () => run.status };
}

const slowWhen = `'${SLOW_TEXT}' ~= '(a|a)*$'`;

describe('a recipe run with slow ~= steps', () => {
  it('fails the step with the timeout code and proposes nothing', async () => {
    const { rows, propose, runStatus } = await startRun(1, { when: slowWhen });

    expect(rows[0]?.status).toBe('FAILED');
    expect(rows[0]?.errorMessage).toContain(TIMED_OUT);
    expect(propose).not.toHaveBeenCalled();
    expect(runStatus()).toBe('FAILED');
  });

  it('shares one budget between 100 slow steps of one run', async () => {
    const { rows, propose, ms } = await startRun(100, { when: slowWhen, on_error: 'continue' });

    expect(rows.every((row) => row.status === 'FAILED')).toBe(true);
    expect(rows.every((row) => row.errorMessage?.startsWith(TIMED_OUT) === true)).toBe(true);
    expect(propose).not.toHaveBeenCalled();
    expect(ms).toBeLessThan(PATTERN_REQUEST_BUDGET_MS + SLACK_MS * 2);
  });

  // The same text gives the same refusal, and each retry would start with a fresh budget.
  it('does not retry a step whose when was refused', async () => {
    const { rows, runStatus } = await startRun(1, {
      when: slowWhen,
      on_error: { retry: { maxAttempts: 5, backoffMs: 100 } },
    });

    expect(rows[0]?.status).toBe('FAILED');
    expect(runStatus()).toBe('FAILED');
  });

  it('hands the run budget to the policy check of each proposed step', async () => {
    // A quick pattern, on a machine that may be too busy for the product's limit.
    const patient = { spentMs: 0, runs: 0, runMs: 30_000, requestMs: 60_000 };
    const { propose } = await startRun(2, { when: "'abc' ~= 'b'" }, undefined, patient);

    const budgets = propose.mock.calls.map((call) => call[2]);
    expect(budgets).toHaveLength(2);
    expect(budgets[0]).toBe(budgets[1]);
    expect((budgets[0] as { spentMs: number }).spentMs).toBeGreaterThan(0);
  });
});
