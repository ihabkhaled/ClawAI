import { vi } from 'vitest';

import { CapabilityClass } from '../../../../common/enums/capability-class.enum';
import { CapabilityOperation } from '../../../../common/enums/capability-operation.enum';
import { RecipeRunRepository } from '../../repositories/recipe-run.repository';
import { RecipeRunnerManager } from '../recipe-runner.manager';
import type { CapabilityApprovalManager } from '../../../agent/managers/capability-approval.manager';
import type { RecipeRepository } from '../../repositories/recipe.repository';

type StepRow = {
  id: string;
  stepId: string;
  stepIndex: number;
  recipeRunId: string;
  status: string;
  output: unknown;
  errorMessage: string | null;
  metadata: unknown;
};

function row(stepId: string, status: string, output: unknown = null): StepRow {
  return {
    id: `row-${stepId}`,
    stepId,
    stepIndex: 0,
    recipeRunId: 'run1',
    status,
    output,
    errorMessage: null,
    metadata: null,
  };
}

const step = (id: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  id,
  capabilityClass: CapabilityClass.FILESYSTEM,
  capabilityOperation: CapabilityOperation.DELETE,
  target: { path: '/tmp/x' },
  ...extra,
});

/** Runs a two-step tail (guarded, then after) behind a finished first step. */
async function runGuarded(
  stdout: string,
  onError?: string,
): Promise<{ rows: StepRow[]; propose: ReturnType<typeof vi.fn>; runStatus: string }> {
  const dsl = {
    schemaVersion: '1',
    metadata: { title: 't' },
    steps: [
      step('first'),
      step('guarded', {
        when: "!($steps.first.output.stdout ~= 'ERROR')",
        ...(onError === undefined ? {} : { on_error: onError }),
      }),
      step('after'),
    ],
  };
  const rows = [
    row('first', 'SUCCEEDED', { stdout }),
    row('guarded', 'PENDING'),
    row('after', 'PENDING'),
  ];
  const run = {
    id: 'run1',
    recipeId: 'r1',
    userId: 'u1',
    deviceId: 'd1',
    status: 'RUNNING',
    params: {},
    dryRun: false,
  };
  const propose = vi.fn().mockResolvedValue({ id: 'inv', status: 'PENDING_APPROVAL' });
  const update = (id: string, data: Record<string, unknown>): Promise<void> => {
    Object.assign(rows.find((candidate) => candidate.id === id) ?? {}, data);
    return Promise.resolve();
  };
  const runRepo = {
    findRunByIdInternal: vi.fn(() =>
      Promise.resolve({ ...run, steps: rows.map((r) => ({ ...r })) }),
    ),
    findStepByInvocationId: vi.fn().mockResolvedValue(row('first', 'RUNNING')),
    findStepsForRun: vi.fn(() => Promise.resolve(rows.map((r) => ({ ...r })))),
    claimPendingStep: vi.fn().mockResolvedValue(true),
    updateStep: vi.fn(update),
    updateStepMetadata: vi.fn().mockResolvedValue(undefined),
    updateRun: vi.fn((_id: string, data: { status: string }) => {
      Object.assign(run, data);
      return Promise.resolve(run);
    }),
  };
  expect(RecipeRunRepository.RUN_TERMINAL.has('FAILED')).toBe(true);
  const manager = new RecipeRunnerManager(
    {
      findByIdForUser: vi.fn().mockResolvedValue({ id: 'r1', dsl }),
    } as unknown as RecipeRepository,
    runRepo as unknown as RecipeRunRepository,
    { propose } as unknown as CapabilityApprovalManager,
  );
  await (manager as unknown as { advance: (id: string) => Promise<void> }).advance('run1');
  return { rows, propose, runStatus: run.status };
}

describe('a recipe step whose when cannot be checked safely', () => {
  const longOutput = `ERROR ${'x'.repeat(5000)}`;

  it('fails the step with the code, and neither runs it nor the steps after it', async () => {
    const { rows, propose, runStatus } = await runGuarded(longOutput);

    const guarded = rows.find((r) => r.stepId === 'guarded');
    expect(guarded?.status).toBe('FAILED');
    expect(guarded?.errorMessage).toContain('RECIPE_PATTERN_INPUT_TOO_LONG');
    expect(rows.find((r) => r.stepId === 'after')?.status).toBe('PENDING');
    expect(propose).not.toHaveBeenCalled();
    expect(runStatus).toBe('FAILED');
  });

  it('follows on_error continue without treating the step as skipped', async () => {
    const { rows, propose } = await runGuarded(longOutput, 'continue');

    expect(rows.find((r) => r.stepId === 'guarded')?.status).toBe('FAILED');
    expect(propose).not.toHaveBeenCalled();
  });

  it('keeps skipping a step whose when is simply false', async () => {
    const { rows } = await runGuarded('ERROR short');

    expect(rows.find((r) => r.stepId === 'guarded')?.status).toBe('SKIPPED');
  });
});
