import { describe, expect, it } from 'vitest';

import {
  detectCrashLoop,
  detectResourceSpike,
  detectRootProcess,
  detectUnknownContainer,
} from '../detectors';
import type { ContainerSummary } from '../types';

function makeContainer(overrides: Partial<ContainerSummary> = {}): ContainerSummary {
  return {
    id: 'abc123',
    name: 'claw-chat-service-1',
    composeService: 'chat-service',
    image: 'claw-chat-service:latest',
    state: 'running',
    status: 'Up 2 hours',
    restartCount: 0,
    startedAt: new Date('2026-12-01T00:00:00Z'),
    user: 'nestjs',
    runningAsRoot: false,
    cpuPercent: 1,
    memUsageBytes: 50 * 1024 * 1024,
    memLimitBytes: 512 * 1024 * 1024,
    ...overrides,
  };
}

describe('detectUnknownContainer', () => {
  const known = new Set(['chat-service', 'auth-service']);

  it('returns null for a container whose compose service is known', () => {
    expect(detectUnknownContainer(makeContainer(), known)).toBeNull();
  });

  it('flags a container whose compose service is not on the known list as confirmed-threat', () => {
    const container = makeContainer({
      id: 'zzz',
      name: 'crypto-miner',
      composeService: 'crypto-miner',
    });
    const finding = detectUnknownContainer(container, known);

    expect(finding).not.toBeNull();
    expect(finding?.kind).toBe('unknown-container');
    expect(finding?.severity).toBe('confirmed-threat');
    expect(finding?.containerId).toBe('zzz');
    expect(finding?.summary).toContain('crypto-miner');
  });
});

describe('detectRootProcess', () => {
  const backendServices = new Set(['chat-service', 'file-service']);
  const rootAllowed = new Set(['file-service']);

  it('returns null when the container is not running as root', () => {
    const container = makeContainer({ runningAsRoot: false });
    expect(detectRootProcess(container, backendServices, rootAllowed)).toBeNull();
  });

  it('returns null when the service is on the root-allowed list', () => {
    const container = makeContainer({
      composeService: 'file-service',
      user: '0:0',
      runningAsRoot: true,
    });
    expect(detectRootProcess(container, backendServices, rootAllowed)).toBeNull();
  });

  it('returns null for a non-backend (vendored) container, even if it runs as root', () => {
    const container = makeContainer({
      composeService: 'redis',
      user: 'root',
      runningAsRoot: true,
    });
    expect(detectRootProcess(container, backendServices, rootAllowed)).toBeNull();
  });

  it('flags a backend container running as root that is not on the root-allowed list', () => {
    const container = makeContainer({
      composeService: 'chat-service',
      user: '0:0',
      runningAsRoot: true,
    });
    const finding = detectRootProcess(container, backendServices, rootAllowed);

    expect(finding).not.toBeNull();
    expect(finding?.kind).toBe('root-process');
    expect(finding?.severity).toBe('suspicious');
    expect(finding?.evidence).toEqual({ user: '0:0' });
  });
});

describe('detectCrashLoop', () => {
  it('returns null when restarts-in-window is below the threshold', () => {
    expect(detectCrashLoop(makeContainer(), 2, 3)).toBeNull();
  });

  it('flags the container once restarts-in-window reaches the threshold', () => {
    const container = makeContainer({ restartCount: 7 });
    const finding = detectCrashLoop(container, 3, 3);

    expect(finding).not.toBeNull();
    expect(finding?.kind).toBe('crash-loop');
    expect(finding?.severity).toBe('suspicious');
    expect(finding?.evidence).toMatchObject({ restartCount: 7, restartsInWindow: 3 });
  });
});

describe('detectResourceSpike', () => {
  const thresholds = {
    resourceBaselineMinSamples: 5,
    resourceSpikeStddevMultiplier: 4,
    resourceSpikeMinCpuPercent: 50,
    resourceSpikeMinMemBytes: 256 * 1024 * 1024,
  };

  it('returns null when there are not enough baseline samples yet', () => {
    const container = makeContainer({ cpuPercent: 99 });
    const finding = detectResourceSpike(
      container,
      [{ metric: 'cpu', current: 99, mean: 1, stddev: 0.1, sampleCount: 2 }],
      thresholds,
    );
    expect(finding).toBeNull();
  });

  it('returns null when the current reading is below the absolute floor', () => {
    const container = makeContainer({ cpuPercent: 10 });
    const finding = detectResourceSpike(
      container,
      [{ metric: 'cpu', current: 10, mean: 1, stddev: 0.1, sampleCount: 10 }],
      thresholds,
    );
    expect(finding).toBeNull();
  });

  it('returns null for a reading close to baseline, even above the floor', () => {
    const container = makeContainer({ cpuPercent: 55 });
    const finding = detectResourceSpike(
      container,
      [{ metric: 'cpu', current: 55, mean: 50, stddev: 5, sampleCount: 10 }],
      thresholds,
    );
    expect(finding).toBeNull();
  });

  it('flags a CPU reading far above its own baseline', () => {
    const container = makeContainer({ cpuPercent: 400 });
    const finding = detectResourceSpike(
      container,
      [{ metric: 'cpu', current: 400, mean: 5, stddev: 1, sampleCount: 10 }],
      thresholds,
    );

    expect(finding).not.toBeNull();
    expect(finding?.kind).toBe('resource-spike');
    expect(finding?.severity).toBe('suspicious');
    expect(finding?.evidence).toMatchObject({ metric: 'cpu' });
  });

  it('flags a memory reading far above its own baseline', () => {
    const container = makeContainer({ memUsageBytes: 2 * 1024 * 1024 * 1024 });
    const finding = detectResourceSpike(
      container,
      [
        { metric: 'cpu', current: 1, mean: 1, stddev: 0.1, sampleCount: 10 },
        {
          metric: 'memory',
          current: 2 * 1024 * 1024 * 1024,
          mean: 50 * 1024 * 1024,
          stddev: 5 * 1024 * 1024,
          sampleCount: 10,
        },
      ],
      thresholds,
    );

    expect(finding).not.toBeNull();
    expect(finding?.kind).toBe('resource-spike');
    expect(finding?.evidence).toMatchObject({ metric: 'memory' });
  });
});
