import { type Mocked, vi } from 'vitest';
import { CapabilityInvocationStatus } from '../../../../common/enums/capability-invocation-status.enum';
import { RecipeRunnerManager } from '../recipe-runner.manager';
import type { CapabilityApprovalManager } from '../../../agent/managers/capability-approval.manager';
import type { RecipeRepository } from '../../repositories/recipe.repository';
import type { RecipeRunRepository } from '../../repositories/recipe-run.repository';

type Row = Record<string, unknown> & { id: string; stepId: string; status: string };

const step = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  capabilityClass: 'FILESYSTEM',
  capabilityOperation: 'WRITE',
  target: { path: `/tmp/${id}` },
  ...extra,
});

const row = (stepId: string, status: string, invocationId: string | null): Row => ({
  id: `row-${stepId}`,
  recipeRunId: 'run1',
  stepId,
  status,
  invocationId,
  output: null,
  metadata: null,
});

/** Holds real state: every read is a snapshot and the claim is check-and-set, as in the database. */
function statefulRepo(rows: Row[]) {
  const run = { id: 'run1', recipeId: 'r1', userId: 'u1', deviceId: 'd1', status: 'RUNNING' };
  const find = (id: string) => rows.find((r) => r.id === id) as Row;
  const snapshot = () => rows.map((r) => ({ ...r }));
  return {
    run,
    findRunByIdInternal: vi.fn(async () => ({ ...run, steps: snapshot() })),
    findStepsForRun: vi.fn(async () => snapshot()),
    findStepByInvocationId: vi.fn(async (id: string) => {
      const found = rows.find((r) => r['invocationId'] === id);
      return found === undefined ? null : { ...found };
    }),
    claimPendingStep: vi.fn(async (id: string) => {
      const target = find(id);
      if (target.status !== 'PENDING') return false;
      target.status = 'RUNNING';
      return true;
    }),
    updateStep: vi.fn(async (id: string, data: object) => Object.assign(find(id), data)),
    updateStepMetadata: vi.fn(async (id: string, metadata: object) =>
      Object.assign(find(id), { metadata }),
    ),
    updateRun: vi.fn(async (_id: string, data: object) => Object.assign(run, data)),
  };
}

function runnerFor(
  steps: object[],
  repo: ReturnType<typeof statefulRepo>,
  propose: CapabilityApprovalManager['propose'],
): RecipeRunnerManager {
  const dsl = { schemaVersion: '1', metadata: { title: 't' }, steps };
  const recipes = { findByIdForUser: vi.fn().mockResolvedValue({ id: 'r1', dsl }) };
  return new RecipeRunnerManager(
    recipes as unknown as Mocked<RecipeRepository>,
    repo as unknown as Mocked<RecipeRunRepository>,
    { propose } as unknown as CapabilityApprovalManager,
  );
}

const proposal = { id: 'inv-d', status: 'AUTO_APPROVED' } as never;

describe('RecipeRunnerManager: claiming a step before proposing it', () => {
  const join = [
    step('b', { on_success: ['d'] }),
    step('c', { on_success: ['d'] }),
    step('d', { on_success: [] }),
  ];

  it('proposes a step once when its two parallel predecessors finish together', async () => {
    const rows = [
      row('b', 'RUNNING', 'inv-b'),
      row('c', 'RUNNING', 'inv-c'),
      row('d', 'PENDING', null),
    ];
    const repo = statefulRepo(rows);
    const propose = vi.fn().mockResolvedValue(proposal);
    const runner = runnerFor(join, repo, propose);

    await Promise.all(
      ['inv-b', 'inv-c'].map((id) =>
        runner.onStepInvocationTerminated(id, CapabilityInvocationStatus.EXECUTED, {}, null),
      ),
    );

    expect(propose).toHaveBeenCalledTimes(1);
    expect(rows[2]).toMatchObject({ status: 'RUNNING', invocationId: 'inv-d' });
  });

  it.each([
    ['continue', 'FAILED'],
    ['abort', 'FAILED'],
  ])('leaves no claimed step behind when the proposal fails (%s)', async (onError, runStatus) => {
    const rows = [row('a', 'RUNNING', 'inv-a'), row('d', 'PENDING', null)];
    const repo = statefulRepo(rows);
    const propose = vi.fn().mockRejectedValue(new Error('database down'));
    const runner = runnerFor([step('a'), step('d', { on_error: onError })], repo, propose);

    await runner.onStepInvocationTerminated('inv-a', CapabilityInvocationStatus.EXECUTED, {}, null);

    expect(rows[1]).toMatchObject({ status: 'FAILED' });
    expect(repo.run.status).toBe(runStatus);
  });

  it('frees the claim for a retry when the proposal fails', async () => {
    vi.useFakeTimers();
    const rows = [row('a', 'RUNNING', 'inv-a'), row('d', 'PENDING', null)];
    const repo = statefulRepo(rows);
    const propose = vi
      .fn()
      .mockRejectedValueOnce(new Error('database down'))
      .mockResolvedValue(proposal);
    const onError = { retry: { maxAttempts: 2, backoffMs: 1000 } };
    const runner = runnerFor([step('a'), step('d', { on_error: onError })], repo, propose);

    await runner.onStepInvocationTerminated('inv-a', CapabilityInvocationStatus.EXECUTED, {}, null);
    expect(rows[1]).toMatchObject({ status: 'PENDING' });
    await vi.advanceTimersByTimeAsync(1000);
    vi.useRealTimers();

    expect(propose).toHaveBeenCalledTimes(2);
    expect(rows[1]).toMatchObject({ status: 'RUNNING', invocationId: 'inv-d' });
  });

  it('closes a claimed step that never got its proposal when the run times out', async () => {
    const rows = [row('a', 'RUNNING', 'inv-a'), row('d', 'RUNNING', null)];
    const repo = statefulRepo(rows);

    await runnerFor([], repo, vi.fn()).timeOut('run1');

    expect(rows.map((r) => r.status)).toEqual(['RUNNING', 'FAILED']);
  });
});
