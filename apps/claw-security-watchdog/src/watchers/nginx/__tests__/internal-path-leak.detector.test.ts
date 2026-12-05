import { describe, expect, it } from 'vitest';

import {
  detectInternalPathLeak,
  type InternalPathLeakConfig,
} from '../internal-path-leak.detector';
import type { ParsedNginxAccessLine } from '../types';

const CONFIG: InternalPathLeakConfig = {
  internalOnlyPathPrefixes: ['/api/v1/internal/', '/api/v1/llamacpp/internal/'],
};

function makeLine(path: string, status: number): ParsedNginxAccessLine {
  return {
    time: null,
    remoteAddr: '203.0.113.50',
    method: 'GET',
    path,
    protocol: 'HTTP/1.1',
    status,
    bytesSent: 256,
    referer: '-',
    userAgent: 'curl/8',
    raw: '',
  };
}

describe('detectInternalPathLeak', () => {
  it('reports nothing for an internal-only path that correctly answers 404', () => {
    expect(
      detectInternalPathLeak(makeLine('/api/v1/internal/chat-shares', 404), CONFIG),
    ).toBeNull();
  });

  it('reports nothing for a normal, non-internal route regardless of status', () => {
    expect(detectInternalPathLeak(makeLine('/api/v1/health', 200), CONFIG)).toBeNull();
    expect(detectInternalPathLeak(makeLine('/api/v1/auth/login', 401), CONFIG)).toBeNull();
  });

  it('flags a confirmed-threat when an internal-only route answers 200 instead of 404', () => {
    const finding = detectInternalPathLeak(
      makeLine('/api/v1/internal/highlight-worker/jobs', 200),
      CONFIG,
    );
    expect(finding).toMatchObject({
      severity: 'confirmed-threat',
      kind: 'internal-path-leak',
      source: '203.0.113.50',
    });
    expect(finding?.evidence).toMatchObject({ matchedPrefix: '/api/v1/internal/', status: 200 });
  });

  it('flags any non-404 status on an internal-only route, not just 200 (e.g. a 500 still proves the route was reached)', () => {
    const finding = detectInternalPathLeak(makeLine('/api/v1/llamacpp/internal/pull', 500), CONFIG);
    expect(finding).toMatchObject({
      severity: 'confirmed-threat',
      evidence: { matchedPrefix: '/api/v1/llamacpp/internal/' },
    });
  });

  it('matches every configured internal-only prefix independently', () => {
    expect(
      detectInternalPathLeak(makeLine('/api/v1/llamacpp/internal/status', 404), CONFIG),
    ).toBeNull();
    const finding = detectInternalPathLeak(
      makeLine('/api/v1/llamacpp/internal/status', 200),
      CONFIG,
    );
    expect(finding?.kind).toBe('internal-path-leak');
  });

  it('does not match a path that merely contains the prefix string elsewhere, only a true prefix', () => {
    expect(
      detectInternalPathLeak(makeLine('/api/v1/public/api/v1/internal/decoy', 200), CONFIG),
    ).toBeNull();
  });
});
