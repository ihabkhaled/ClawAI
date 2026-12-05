import { describe, expect, it, vi } from 'vitest';

import type { ContainerHandle, ContainerRuntime, ReplayObservation } from '../container-runtime';
import { SandboxRunner } from '../sandbox-runner';
import type { HttpReplayTarget, RunnableReproductionTarget } from '../types';

/**
 * In-memory fake `ContainerRuntime`. Never touches Docker — this is the
 * whole point: SandboxRunner's unit tests must not spin up a real
 * container.
 */
class FakeContainerRuntime implements ContainerRuntime {
  createCalls: RunnableReproductionTarget[] = [];
  destroyCalls: ContainerHandle[] = [];

  constructor(
    private readonly replayResult: ReplayObservation | (() => ReplayObservation) = {
      vulnerabilityTriggered: false,
      details: 'no-op',
    },
    private readonly replayError: Error | null = null,
    private readonly createError: Error | null = null,
  ) {}

  async createContainer(target: RunnableReproductionTarget): Promise<ContainerHandle> {
    this.createCalls.push(target);
    if (this.createError) {
      throw this.createError;
    }
    return { id: 'fake-container-1' };
  }

  async replay(
    _handle: ContainerHandle,
    _target: RunnableReproductionTarget,
  ): Promise<ReplayObservation> {
    if (this.replayError) {
      throw this.replayError;
    }
    return typeof this.replayResult === 'function' ? this.replayResult() : this.replayResult;
  }

  async destroyContainer(handle: ContainerHandle): Promise<void> {
    this.destroyCalls.push(handle);
  }
}

function httpTarget(overrides: Partial<HttpReplayTarget> = {}): HttpReplayTarget {
  return {
    kind: 'http-replay',
    findingId: 'finding-1',
    sandboxImage: 'clawai-watchdog-sandbox-base:latest',
    sandboxEnv: { SANDBOX_MODE: 'true' },
    request: {
      method: 'GET',
      path: "/api/widgets?id=1' OR '1'='1",
      host: 'localhost',
      headers: {},
      body: null,
    },
    ...overrides,
  };
}

describe('SandboxRunner', () => {
  it('refuses a target that resembles production, without touching the runtime at all', async () => {
    const runtime = new FakeContainerRuntime();
    const runner = new SandboxRunner(runtime);

    const result = await runner.run(
      httpTarget({ request: { ...httpTarget().request, host: 'api.clawai.com' } }),
    );

    expect(result).toEqual({ reproduced: false, evidence: 'refused: target resembles production' });
    expect(runtime.createCalls).toHaveLength(0);
    expect(runtime.destroyCalls).toHaveLength(0);
  });

  it('runs a successful reproduction against the fake runtime and tears the container down', async () => {
    const runtime = new FakeContainerRuntime({
      vulnerabilityTriggered: true,
      details: 'sandbox returned 200 with the full users table — SQLi confirmed',
    });
    const runner = new SandboxRunner(runtime);

    const target = httpTarget();
    const result = await runner.run(target);

    expect(result).toEqual({
      reproduced: true,
      evidence: 'sandbox returned 200 with the full users table — SQLi confirmed',
    });
    expect(runtime.createCalls).toEqual([target]);
    expect(runtime.destroyCalls).toEqual([{ id: 'fake-container-1' }]);
  });

  it('passes a not-reproducible finding straight through to alerting, without touching the runtime', async () => {
    const runtime = new FakeContainerRuntime();
    const runner = new SandboxRunner(runtime);

    const result = await runner.run({
      kind: 'not-reproducible',
      findingId: 'finding-2',
      reason: 'auth-failure bursts are not safely reproducible',
    });

    expect(result).toEqual({
      reproduced: null,
      evidence: 'not reproducible, pass through to alerting',
    });
    expect(runtime.createCalls).toHaveLength(0);
    expect(runtime.destroyCalls).toHaveLength(0);
  });

  it('always tears the container down, even when the fake runtime throws mid-replay', async () => {
    const runtime = new FakeContainerRuntime(undefined, new Error('replay exploded'));
    const runner = new SandboxRunner(runtime);

    const result = await runner.run(httpTarget());

    expect(result.reproduced).toBe(false);
    expect(result.evidence).toContain('replay exploded');
    expect(runtime.destroyCalls).toEqual([{ id: 'fake-container-1' }]);
  });

  it('does not attempt teardown when createContainer itself throws (nothing to tear down)', async () => {
    const runtime = new FakeContainerRuntime(
      undefined,
      null,
      new Error('docker daemon unreachable'),
    );
    const runner = new SandboxRunner(runtime);

    const result = await runner.run(httpTarget());

    expect(result.reproduced).toBe(false);
    expect(result.evidence).toContain('docker daemon unreachable');
    expect(runtime.destroyCalls).toHaveLength(0);
  });

  it('swallows a teardown failure rather than letting it mask the real result or throw', async () => {
    const runtime = new FakeContainerRuntime({
      vulnerabilityTriggered: false,
      details: 'no injection observed',
    });
    runtime.destroyContainer = vi.fn().mockRejectedValue(new Error('rm failed'));
    const runner = new SandboxRunner(runtime);

    const result = await runner.run(httpTarget());

    expect(result).toEqual({ reproduced: false, evidence: 'no injection observed' });
  });
});
