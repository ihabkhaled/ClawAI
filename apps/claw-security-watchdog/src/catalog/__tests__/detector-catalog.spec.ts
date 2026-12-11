import { describe, expect, it } from 'vitest';

import { VERDICT_KINDS } from '../../explorer/verdict.constants';
import { DASHBOARD_DOMAINS } from '../../self-protection/watcher-domains.constants';
import { CERTIFICATE_DETECTORS } from '../certificate-detectors';
import { DATABASE_DETECTORS } from '../database-detectors';
import { DETECTOR_CATALOG, getDetectorGuidance } from '../detector-catalog';
import { HOST_AUTH_DETECTORS } from '../host-auth-detectors';
import { MCP_DETECTORS } from '../mcp-detectors';
import { NETWORK_DETECTORS } from '../network-detectors';
import { OPERATIONS_DETECTORS } from '../operations-detectors';
import { SERVER_DETECTORS } from '../server-detectors';
import { SIGNAL_DETECTORS } from '../signal-detectors';
import { WEB_DETECTORS } from '../web-detectors';

const verdictKinds = VERDICT_KINDS.flatMap((entry) => entry.kinds);
const entries = Object.entries(DETECTOR_CATALOG);

describe('detector catalog coverage', () => {
  it('has an entry for every kind that has a verdict', () => {
    expect(verdictKinds.filter((kind) => !Object.hasOwn(DETECTOR_CATALOG, kind))).toEqual([]);
  });

  it('has no entry for a kind that no verdict list holds', () => {
    expect(Object.keys(DETECTOR_CATALOG).filter((kind) => !verdictKinds.includes(kind))).toEqual(
      [],
    );
  });

  it('defines each kind in only one data file', () => {
    const parts = [
      WEB_DETECTORS,
      HOST_AUTH_DETECTORS,
      SERVER_DETECTORS,
      DATABASE_DETECTORS,
      NETWORK_DETECTORS,
      MCP_DETECTORS,
      CERTIFICATE_DETECTORS,
      OPERATIONS_DETECTORS,
      SIGNAL_DETECTORS,
    ];
    expect(parts.flatMap((part) => Object.keys(part))).toHaveLength(entries.length);
  });
});

describe('detector catalog text', () => {
  it.each(entries)('%s is complete', (_kind, entry) => {
    for (const text of Object.values(entry)) {
      expect(text.trim()).not.toBe('');
    }
    expect(entry.title.endsWith('.')).toBe(false);
  });

  it.each(entries)('%s names real dashboard domains', (_kind, entry) => {
    for (const watcher of entry.watcher.split(', ')) {
      expect(DASHBOARD_DOMAINS).toContain(watcher);
    }
  });

  it('holds no IP address', () => {
    expect(JSON.stringify(DETECTOR_CATALOG)).not.toMatch(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/);
  });
});

describe('getDetectorGuidance', () => {
  it('returns the guidance without the watcher field', () => {
    const guidance = getDetectorGuidance('attack-served');
    expect(guidance?.title).toBe(DETECTOR_CATALOG['attack-served']?.title);
    expect(Object.keys(guidance ?? {}).sort()).toEqual([
      'check',
      'escalate',
      'falsePositives',
      'meaning',
      'title',
    ]);
  });

  it('takes the first known part of a joined kind', () => {
    expect(getDetectorGuidance('attack-signature+unexpected-admin-access')).toEqual(
      getDetectorGuidance('attack-signature'),
    );
    expect(getDetectorGuidance('nope+unexpected-admin-access')).toEqual(
      getDetectorGuidance('unexpected-admin-access'),
    );
  });

  it.each([null, undefined, '', '+', 'no-such-kind'])('returns null for %s', (kind) => {
    expect(getDetectorGuidance(kind)).toBeNull();
  });

  it.each(['constructor', '__proto__', 'toString', 'hasOwnProperty', 'constructor+__proto__'])(
    'returns null for the prototype key %s',
    (kind) => {
      expect(getDetectorGuidance(kind)).toBeNull();
    },
  );
});
