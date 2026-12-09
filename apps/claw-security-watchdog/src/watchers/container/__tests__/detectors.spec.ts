import { describe, expect, it } from 'vitest';

import { loadContainerWatcherConfig } from '../config';
import {
  detectContainerFindings,
  detectCrashLoop,
  detectDangerousMounts,
  detectHostNetwork,
  detectNotRunning,
  detectOomKilled,
  detectPrivileged,
  detectRootProcess,
  detectUnexpectedImage,
  detectUnhealthy,
  detectUnknownContainer,
} from '../detectors';
import { makeContainer } from './fixtures';

const policy = loadContainerWatcherConfig();

describe('container detectors (pure)', () => {
  it('a healthy known container has no findings', () => {
    expect(detectContainerFindings(makeContainer(), 0, policy)).toEqual([]);
  });

  it('flags an unknown container as confirmed-threat', () => {
    const found = detectUnknownContainer(
      makeContainer({ name: 'miner', composeService: 'miner' }),
      policy,
    );
    expect(found).toMatchObject({ kind: 'unknown-container', severity: 'confirmed-threat' });
  });

  it('flags root only for our backend services not on the root-allowed list', () => {
    const root = { user: '0:0', runningAsRoot: true };
    expect(detectRootProcess(makeContainer(root), policy)?.kind).toBe('root-process');
    expect(
      detectRootProcess(makeContainer({ ...root, composeService: 'file-service' }), policy),
    ).toBeNull();
    expect(
      detectRootProcess(makeContainer({ ...root, composeService: 'redis' }), policy),
    ).toBeNull();
  });

  it('flags privileged and host network, honouring the allow-lists', () => {
    expect(detectPrivileged(makeContainer({ privileged: true }), policy)?.severity).toBe(
      'confirmed-threat',
    );
    expect(
      detectPrivileged(makeContainer({ privileged: true }), {
        ...policy,
        privilegedAllowedComposeServices: new Set(['chat-service']),
      }),
    ).toBeNull();
    expect(detectHostNetwork(makeContainer({ networkMode: 'host' }), policy)?.kind).toBe(
      'host-network',
    );
    expect(detectHostNetwork(makeContainer(), policy)).toBeNull();
  });

  it('classifies mounts: docker socket and host root are threats, /etc is suspicious, data volumes pass', () => {
    const mounts = [
      { source: '/var/run/docker.sock', destination: '/var/run/docker.sock', rw: true },
      { source: '/', destination: '/host', rw: false },
      { source: '/etc/', destination: '/hostetc', rw: true },
      { source: '/srv/clawai/data', destination: '/data', rw: true },
      { source: '/etcetera', destination: '/x', rw: true },
    ];
    const found = detectDangerousMounts(makeContainer({ mounts }), policy);
    expect(found.map((entry) => [entry.kind, entry.severity])).toEqual([
      ['docker-socket-mount', 'confirmed-threat'],
      ['host-root-mount', 'confirmed-threat'],
      ['sensitive-mount', 'suspicious'],
    ]);
    expect(
      detectDangerousMounts(makeContainer({ mounts }), {
        ...policy,
        sensitiveMountAllowedComposeServices: new Set(['chat-service']),
      }),
    ).toEqual([]);
  });

  it('flags a backend image that is not ours, accepts registry-prefixed builds', () => {
    expect(detectUnexpectedImage(makeContainer({ image: 'evil/miner:1' }), policy)?.kind).toBe(
      'unexpected-image',
    );
    expect(
      detectUnexpectedImage(
        makeContainer({ image: 'ghcr.io/org/claw-chat-service:1.2@sha256:ab' }),
        policy,
      ),
    ).toBeNull();
    expect(
      detectUnexpectedImage(makeContainer({ composeService: 'redis', image: 'redis:7' }), policy),
    ).toBeNull();
  });

  it('applies the crash-loop threshold, oom and unhealthy', () => {
    expect(detectCrashLoop(makeContainer(), 2, policy)).toBeNull();
    expect(detectCrashLoop(makeContainer(), 3, policy)?.kind).toBe('crash-loop');
    expect(detectOomKilled(makeContainer({ oomKilled: true }))?.kind).toBe('oom-killed');
    expect(detectUnhealthy(makeContainer({ health: 'unhealthy' }))?.kind).toBe('unhealthy');
    expect(detectUnhealthy(makeContainer({ health: 'starting' }))).toBeNull();
  });

  it('flags failed exits and dead containers but not clean one-shot exits', () => {
    expect(detectNotRunning(makeContainer({ state: 'exited', exitCode: 137 }), policy)?.kind).toBe(
      'not-running',
    );
    expect(detectNotRunning(makeContainer({ state: 'exited', exitCode: 0 }), policy)).toBeNull();
    expect(detectNotRunning(makeContainer({ state: 'dead', exitCode: null }), policy)?.kind).toBe(
      'not-running',
    );
    expect(detectNotRunning(makeContainer({ state: 'running' }), policy)).toBeNull();
  });
});
