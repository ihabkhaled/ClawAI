import { describe, expect, it } from 'vitest';

import { detectUnexpectedSource } from '../unexpected-source.detector.js';
import { createMcpWatcherState } from '../../types.js';
import { makeConnectionAttempt, makeToolInvocation } from './fixtures.js';

const baseConfig = { extraBlockedHostSubstrings: [] as string[] };

describe('detectUnexpectedSource', () => {
  it('flags a connection attempt to a private/internal-shaped host as a confirmed threat', () => {
    const state = createMcpWatcherState();
    const event = makeConnectionAttempt({ host: '169.254.169.254' });

    const findings = detectUnexpectedSource([event], state, baseConfig);

    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      kind: 'unexpected-connection-source',
      severity: 'confirmed-threat',
    });
    expect((findings[0]?.evidence as { reason: string }).reason).toBe('private-or-metadata-range');
  });

  it('flags a cloud metadata hostname', () => {
    const state = createMcpWatcherState();
    const event = makeConnectionAttempt({ host: 'metadata.google.internal' });

    const findings = detectUnexpectedSource([event], state, baseConfig);

    expect(findings).toHaveLength(1);
    expect(findings[0]?.severity).toBe('confirmed-threat');
  });

  it('flags an attempt the egress guard already refused (outcome url-blocked)', () => {
    const state = createMcpWatcherState();
    const event = makeConnectionAttempt({ host: 'sneaky.example.com', outcome: 'url-blocked' });

    const findings = detectUnexpectedSource([event], state, baseConfig);

    expect(findings).toHaveLength(1);
    expect((findings[0]?.evidence as { reason: string }).reason).toBe('egress-guard-refused');
  });

  it('flags a host matching an operator-configured blocklist substring', () => {
    const state = createMcpWatcherState();
    const event = makeConnectionAttempt({ host: 'api.suspicious-vendor.test' });

    const findings = detectUnexpectedSource([event], state, {
      extraBlockedHostSubstrings: ['suspicious-vendor'],
    });

    expect(findings).toHaveLength(1);
    expect((findings[0]?.evidence as { reason: string }).reason).toBe('configured-blocklist');
  });

  it('flags host drift: the same server suddenly connecting from a different host', () => {
    const state = createMcpWatcherState();
    const first = makeConnectionAttempt({
      serverId: 'server-9',
      host: 'mcp.trusted.example.com',
      outcome: 'ok',
    });
    const second = makeConnectionAttempt({
      serverId: 'server-9',
      host: 'mcp.hijacked.example.com',
      outcome: 'ok',
    });

    const firstFindings = detectUnexpectedSource([first], state, baseConfig);
    const secondFindings = detectUnexpectedSource([second], state, baseConfig);

    expect(firstFindings).toHaveLength(0);
    expect(secondFindings).toHaveLength(1);
    expect(secondFindings[0]).toMatchObject({
      kind: 'unexpected-connection-source',
      severity: 'suspicious',
    });
  });

  it('does not flag a server connecting again from the same, previously-seen host', () => {
    const state = createMcpWatcherState();
    const event = makeConnectionAttempt({
      serverId: 'server-9',
      host: 'mcp.trusted.example.com',
      outcome: 'ok',
    });

    detectUnexpectedSource([event], state, baseConfig);
    const findings = detectUnexpectedSource([event], state, baseConfig);

    expect(findings).toHaveLength(0);
  });

  it('does not flag a normal public host on a first connection', () => {
    const state = createMcpWatcherState();
    const event = makeConnectionAttempt({ host: 'mcp.deepwiki.com' });

    expect(detectUnexpectedSource([event], state, baseConfig)).toHaveLength(0);
  });

  it('ignores tool-invocation events (they carry no host)', () => {
    const state = createMcpWatcherState();
    const event = makeToolInvocation();

    expect(detectUnexpectedSource([event], state, baseConfig)).toHaveLength(0);
  });
});
