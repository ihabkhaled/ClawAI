import { describe, expect, it } from 'vitest';

import { loadContainerWatcherConfig } from '../config';
import { isRootUser, parseDockerSnapshot, resolveComposeService } from '../docker-snapshot';
import { rawContainer } from './fixtures';

const known = loadContainerWatcherConfig().knownComposeServices;

describe('docker.json parsing', () => {
  it('resolves compose services behind project prefixes and replica suffixes', () => {
    expect(resolveComposeService('/claw-chat-service-1', known)).toBe('chat-service');
    expect(resolveComposeService('clawai-pg-chat-1', known)).toBe('pg-chat');
    expect(resolveComposeService('nginx', known)).toBe('nginx');
    expect(resolveComposeService('claw-crypto-miner-1', known)).toBe('crypto-miner');
  });

  it.each(['x-mongodb', 'evil-redis-1', 'miner-pg-chat', 'claw-x-nginx'])(
    'does not take %s for a known service',
    (name) => {
      expect(known.has(resolveComposeService(name, known))).toBe(false);
    },
  );

  it('detects root users', () => {
    expect(isRootUser('0')).toBe(true);
    expect(isRootUser('root:root')).toBe(true);
    expect(isRootUser('')).toBe(false);
    expect(isRootUser('nestjs')).toBe(false);
  });

  it('normalizes entries and survives malformed ones', () => {
    const parsed = parseDockerSnapshot(
      {
        containers: [
          rawContainer({
            user: '0:0',
            exitCode: 'x',
            mounts: [{ source: '/a', destination: '/b' }],
          }),
          { nope: true },
          'junk',
          rawContainer({ id: 'c2', name: '/redis', ports: ['0.0.0.0:6379->6379/tcp'] }),
        ],
      },
      known,
    );
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      runningAsRoot: true,
      exitCode: null,
      composeService: 'chat-service',
    });
    expect(parsed[0]?.mounts).toEqual([{ source: '/a', destination: '/b', rw: true }]);
    expect(parsed[1]).toMatchObject({ name: 'redis', composeService: 'redis' });
  });

  it('returns nothing for a snapshot without a containers array', () => {
    expect(parseDockerSnapshot({}, known)).toEqual([]);
  });
});
