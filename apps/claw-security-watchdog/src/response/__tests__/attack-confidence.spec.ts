import { describe, expect, it } from 'vitest';

import { AttackConfidence } from '../attack-confidence';
import { ACCESS_LOG, ATTACKER, webEvent } from './support/fakes';

const confidence = (): AttackConfidence => new AttackConfidence([ACCESS_LOG]);
const NOW = 1_000_000;

describe('AttackConfidence', () => {
  it.each(['attack-served', 'success-after-attack', 'attack-served+admin-probe'])(
    'one confirmed %s is enough',
    (kind) => {
      expect(confidence().observe(webEvent({ kind }), NOW)?.address).toBe(ATTACKER);
    },
  );

  it.each(['attack-signature', 'probe-succeeded'])(
    'a single confirmed %s is not; three different requests are',
    (kind) => {
      const rule = confidence();
      expect(rule.observe(webEvent({ kind, path: '/a' }), NOW)).toBeNull();
      expect(rule.observe(webEvent({ kind, path: '/b' }), NOW + 1)).toBeNull();
      expect(rule.observe(webEvent({ kind, path: '/c' }), NOW + 2)?.requests).toBe(3);
    },
  );

  it('names an IPv4-mapped source as the IPv4 it carries, so protected addresses match it', () => {
    const event = webEvent({ source: `::ffff:${ATTACKER}`, kind: 'attack-served' });
    expect(confidence().observe(event, NOW)?.address).toBe(ATTACKER);
  });

  it('does not count the same request repeated', () => {
    const rule = confidence();
    for (let index = 0; index < 10; index += 1) {
      expect(rule.observe(webEvent({ kind: 'probe-succeeded' }), NOW + index)).toBeNull();
    }
  });

  it('forgets requests older than the window', () => {
    const rule = confidence();
    rule.observe(webEvent({ kind: 'attack-signature', path: '/a' }), NOW);
    rule.observe(webEvent({ kind: 'attack-signature', path: '/b' }), NOW);
    expect(
      rule.observe(webEvent({ kind: 'attack-signature', path: '/c' }), NOW + 16 * 60_000),
    ).toBeNull();
  });

  it('never blocks on suspicious findings alone, however many', () => {
    const rule = confidence();
    for (let index = 0; index < 20; index += 1) {
      const event = webEvent({
        kind: 'attack-signature',
        severity: 'suspicious',
        path: `/${index}`,
      });
      expect(rule.observe(event, NOW + index)).toBeNull();
    }
  });

  it('counts earlier suspicious requests toward a confirmed one', () => {
    const rule = confidence();
    rule.observe(webEvent({ kind: 'path-sweep', severity: 'suspicious', path: '/a' }), NOW);
    rule.observe(webEvent({ kind: 'attack-signature', severity: 'suspicious', path: '/b' }), NOW);
    expect(rule.observe(webEvent({ kind: 'attack-signature', path: '/c' }), NOW)?.kind).toBe(
      'attack-signature',
    );
  });

  it('a sign-in after failures alone is a person with typos, not an attack', () => {
    const event = webEvent({ kind: 'credential-attack-succeeded', path: '/api/v1/auth/login' });
    expect(confidence().observe(event, NOW)).toBeNull();
  });

  it('blocks a sign-in after an attack from the same address', () => {
    const flagged = webEvent({
      kind: 'credential-attack-succeeded',
      evidence: { attackSignatureSeen: true },
    });
    expect(confidence().observe(flagged, NOW)?.kind).toBe('credential-attack-succeeded');
    const rule = confidence();
    rule.observe(webEvent({ kind: 'login-failure-flood', severity: 'suspicious' }), NOW);
    expect(rule.observe(webEvent({ kind: 'credential-attack-succeeded' }), NOW + 1)).not.toBeNull();
  });

  it.each([
    ['a log a user can write into', webEvent({ filePath: '/host-collector/auth.log' })],
    ['another domain', webEvent({ domain: 'network' })],
    ['a detector that is not an attack', webEvent({ kind: 'error-rate-spike' })],
    ['a source that is not an address', webEvent({ source: 'watchdog-self-protection' })],
  ])('ignores %s', (_name, event) => {
    expect(confidence().observe(event, NOW)).toBeNull();
  });

  it('notes that the address had used the admin API', () => {
    const event = webEvent({
      evidence: { priorSuccess: { adminAccessAt: '2026-12-11T00:00:00Z' } },
    });
    expect(confidence().observe(event, NOW)?.hadAdminAccess).toBe(true);
  });
});
