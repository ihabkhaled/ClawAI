import {
  IncidentEventType,
  IncidentOutcome,
  IncidentSeverity,
} from '../../incidents/enums/incident-stored.enum';
import {
  computeIncidentIdentity,
  deriveIncidentSeverity,
  higherIncidentSeverity,
  incidentIdentityKey,
  normaliseIncidentMessage,
  utcDay,
} from '../utilities/incident-fingerprint.utility';
import { fakeEvent } from './support/in-memory-grouping-prisma.helper';

describe('incident fingerprint', () => {
  it('is the same for one bug whatever the ids, numbers, letter case and spacing', () => {
    const first = fakeEvent(1, {
      sanitizedMessage:
        'Run 3f2504e0-4f89-41d3-9a0c-0305e82c3301 failed at line 12, hash 9f86d081884c',
    });
    const second = fakeEvent(2, {
      sanitizedMessage:
        'run  aaaaaaaa-4f89-41d3-9a0c-0305e82c3302 FAILED at line 9876, hash 0xdeadbeefcafe',
    });
    expect(computeIncidentIdentity(first)).toEqual(computeIncidentIdentity(second));
  });

  it('gives the NFC and NFD forms of one text the same fingerprint', () => {
    const text = 'caf\u00e9 failed';
    expect(normaliseIncidentMessage(text.normalize('NFD'))).toBe(
      normaliseIncidentMessage(text.normalize('NFC')),
    );
  });

  it.each([
    ['error code', { errorCode: 'OTHER' }],
    ['message', { sanitizedMessage: 'something else' }],
    ['outcome', { outcome: IncidentOutcome.TIMEOUT }],
    ['stack hash', { stackFingerprint: 'a'.repeat(64) }],
  ])('differs when the %s differs', (_name, changes) => {
    expect(computeIncidentIdentity(fakeEvent(1, changes)).fingerprint).not.toBe(
      computeIncidentIdentity(fakeEvent(1)).fingerprint,
    );
  });

  it('does not let a copied stack hash join another error', () => {
    const stackFingerprint = 'b'.repeat(64);
    const real = computeIncidentIdentity(fakeEvent(1, { stackFingerprint }));
    const forged = computeIncidentIdentity(
      fakeEvent(2, { stackFingerprint, errorCode: 'INVENTED' }),
    );
    expect(forged.fingerprint).not.toBe(real.fingerprint);
  });

  it('keeps versions and tools apart, and names the event type when there is no tool', () => {
    const base = computeIncidentIdentity(fakeEvent(1));
    const newer = computeIncidentIdentity(fakeEvent(1, { extensionVersion: '2.0.0' }));
    expect(incidentIdentityKey(newer)).not.toBe(incidentIdentityKey(base));
    expect(computeIncidentIdentity(fakeEvent(1, { toolName: null })).component).toBe(
      IncidentEventType.TOOL_CALL,
    );
  });

  it('handles the longest allowed message without slowing down', () => {
    const startedAt = performance.now();
    normaliseIncidentMessage('a1 '.repeat(1333));
    normaliseIncidentMessage('f'.repeat(4000));
    expect(performance.now() - startedAt).toBeLessThan(500);
  });

  it('derives the severity itself and never reaches CRITICAL', () => {
    for (const type of Object.values(IncidentEventType)) {
      for (const outcome of Object.values(IncidentOutcome)) {
        expect(deriveIncidentSeverity(type, outcome)).not.toBe(IncidentSeverity.CRITICAL);
      }
    }
    expect(deriveIncidentSeverity(IncidentEventType.RECOVERY, IncidentOutcome.FAILURE)).toBe(
      IncidentSeverity.HIGH,
    );
    expect(higherIncidentSeverity(IncidentSeverity.LOW, IncidentSeverity.HIGH)).toBe(
      IncidentSeverity.HIGH,
    );
  });

  it('cuts days at midnight UTC', () => {
    expect(utcDay(new Date('2026-12-23T23:59:59.999Z'))).toEqual(
      new Date('2026-12-23T00:00:00.000Z'),
    );
  });
});
