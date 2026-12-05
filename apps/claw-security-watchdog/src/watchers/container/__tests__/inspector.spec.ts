import { describe, expect, it } from 'vitest';

import {
  deriveComposeService,
  isRootUser,
  parseByteSize,
  parseCpuPercent,
  parseMemUsage,
} from '../inspector';

describe('parseByteSize', () => {
  it('parses binary units', () => {
    expect(parseByteSize('12.34MiB')).toBeCloseTo(12.34 * 1024 * 1024, 0);
    expect(parseByteSize('1.953GiB')).toBeCloseTo(1.953 * 1024 ** 3, 0);
  });

  it('parses decimal units and bare bytes', () => {
    expect(parseByteSize('512kB')).toBeCloseTo(512_000, 0);
    expect(parseByteSize('3B')).toBe(3);
  });

  it('returns 0 for an unparseable token', () => {
    expect(parseByteSize('not-a-size')).toBe(0);
  });
});

describe('parseMemUsage', () => {
  it('splits usage and limit', () => {
    const { usageBytes, limitBytes } = parseMemUsage('12.34MiB / 1.953GiB');
    expect(usageBytes).toBeCloseTo(12.34 * 1024 * 1024, 0);
    expect(limitBytes).toBeCloseTo(1.953 * 1024 ** 3, 0);
  });
});

describe('parseCpuPercent', () => {
  it('parses a percentage string', () => {
    expect(parseCpuPercent('12.34%')).toBeCloseTo(12.34, 5);
  });

  it('returns 0 for an unparseable value', () => {
    expect(parseCpuPercent('--')).toBe(0);
  });
});

describe('deriveComposeService', () => {
  it('prefers the compose label when present', () => {
    expect(
      deriveComposeService('/some-container', { 'com.docker.compose.service': 'chat-service' }),
    ).toBe('chat-service');
  });

  it('strips the leading slash, project prefix and replica suffix when no label is present', () => {
    expect(deriveComposeService('/claw-chat-service-1', null)).toBe('chat-service');
  });

  it('falls back to the bare name when nothing else applies', () => {
    expect(deriveComposeService('/mystery', undefined)).toBe('mystery');
  });
});

describe('isRootUser', () => {
  it('treats an empty user as not-asserted, not root', () => {
    expect(isRootUser('')).toBe(false);
  });

  it('recognizes common root spellings', () => {
    expect(isRootUser('0')).toBe(true);
    expect(isRootUser('0:0')).toBe(true);
    expect(isRootUser('root')).toBe(true);
    expect(isRootUser('root:root')).toBe(true);
  });

  it('does not flag a named non-root user', () => {
    expect(isRootUser('nestjs')).toBe(false);
    expect(isRootUser('1000:1000')).toBe(false);
  });
});
