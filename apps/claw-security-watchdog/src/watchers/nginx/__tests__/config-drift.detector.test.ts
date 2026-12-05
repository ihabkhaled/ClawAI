import { describe, expect, it } from 'vitest';

import { ConfigDriftDetector } from '../config-drift.detector';

describe('ConfigDriftDetector', () => {
  it('reports nothing when the committed and running copies match', () => {
    const detector = new ConfigDriftDetector({ configDriftConfirmAfterChecks: 2 });
    expect(detector.observe('locations.conf', 'same content', 'same content')).toBeNull();
  });

  it('reports a single mismatch as suspicious, not confirmed, on the first check', () => {
    const detector = new ConfigDriftDetector({ configDriftConfirmAfterChecks: 2 });
    const finding = detector.observe('locations.conf', 'host copy v2', 'container copy v1 (stale)');
    expect(finding).toMatchObject({
      severity: 'suspicious',
      kind: 'config-drift',
      source: 'locations.conf',
    });
    expect(finding?.evidence).toMatchObject({ consecutiveDriftChecks: 1 });
  });

  it('escalates to confirmed-threat once drift persists for configDriftConfirmAfterChecks checks in a row', () => {
    const detector = new ConfigDriftDetector({ configDriftConfirmAfterChecks: 2 });

    const first = detector.observe('locations.conf', 'host copy v2', 'container copy v1 (stale)');
    expect(first?.severity).toBe('suspicious');

    const second = detector.observe('locations.conf', 'host copy v2', 'container copy v1 (stale)');
    expect(second).toMatchObject({ severity: 'confirmed-threat', kind: 'config-drift-confirmed' });
    expect(second?.evidence).toMatchObject({ consecutiveDriftChecks: 2 });
  });

  it('reproduces the real stale-bind-mount incident: host/git already match, container still serves the old file', () => {
    // docs/11-runbooks/runbook-nginx-stale-config.md: a deploy replaces the host file (new inode),
    // but the container's single-file bind mount still points at the old, unlinked inode.
    const detector = new ConfigDriftDetector({ configDriftConfirmAfterChecks: 1 });
    const committed = 'location /api/v1/highlights { ... } # added in this deploy';
    const stillRunning = 'location /api/v1/highlights was never here # pre-deploy content';

    const finding = detector.observe('locations.conf', committed, stillRunning);
    expect(finding).toMatchObject({ severity: 'confirmed-threat', kind: 'config-drift-confirmed' });
  });

  it('resets the consecutive-check count once the drift resolves, so a later unrelated drift starts at suspicious again', () => {
    const detector = new ConfigDriftDetector({ configDriftConfirmAfterChecks: 2 });

    detector.observe('locations.conf', 'v2', 'v1');
    const confirmed = detector.observe('locations.conf', 'v2', 'v1');
    expect(confirmed?.severity).toBe('confirmed-threat');

    expect(detector.observe('locations.conf', 'v2', 'v2')).toBeNull();

    const freshDrift = detector.observe('locations.conf', 'v3', 'v2');
    expect(freshDrift).toMatchObject({
      severity: 'suspicious',
      evidence: { consecutiveDriftChecks: 1 },
    });
  });

  it('tracks each watched file independently', () => {
    const detector = new ConfigDriftDetector({ configDriftConfirmAfterChecks: 2 });
    expect(detector.observe('nginx.conf', 'same', 'same')).toBeNull();
    expect(detector.observe('locations.conf', 'a', 'b')?.severity).toBe('suspicious');
    expect(detector.observe('nginx.conf', 'same', 'same')).toBeNull();
  });

  it("flags the committed side as unavailable without false-reporting drift when the checkout can't be read", () => {
    const detector = new ConfigDriftDetector({ configDriftConfirmAfterChecks: 2 });
    const finding = detector.observe('nginx.conf', null, 'running content');
    expect(finding).toMatchObject({
      severity: 'suspicious',
      kind: 'config-source-unavailable',
      evidence: { unavailableSide: 'committed' },
    });
  });

  it('flags the running side as unavailable when the container is unreachable', () => {
    const detector = new ConfigDriftDetector({ configDriftConfirmAfterChecks: 2 });
    const finding = detector.observe('nginx.conf', 'committed content', null);
    expect(finding).toMatchObject({
      severity: 'suspicious',
      kind: 'config-source-unavailable',
      evidence: { unavailableSide: 'running' },
    });
  });
});
