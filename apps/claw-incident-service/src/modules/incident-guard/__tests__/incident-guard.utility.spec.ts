import { describe, expect, it } from 'vitest';

import { IncidentDeadlineError } from '../errors/incident-deadline.error';
import { addressSubject } from '../utilities/incident-address.utility';
import { jitteredRetryAfter } from '../utilities/incident-retry-after.utility';
import { withDeadline } from '../utilities/with-deadline.utility';
import { never } from './support/incident-guard.helper';

describe('jitteredRetryAfter', () => {
  it.each([
    [0, 300],
    [1, 1],
    [7, 300],
    [86_400, 300],
    [Number.MAX_SAFE_INTEGER, 300],
  ])('stays between 1 and the maximum for %s of %s', (seconds, max) => {
    for (let round = 0; round < 200; round += 1) {
      const value = jitteredRetryAfter(seconds, max);
      expect(value).toBeGreaterThanOrEqual(1);
      expect(value).toBeLessThanOrEqual(max);
    }
  });

  it('spreads clients out, also at the maximum', () => {
    const values = Array.from({ length: 200 }, () => jitteredRetryAfter(86_400, 300));
    expect(new Set(values).size).toBeGreaterThan(1);
  });
});

describe('addressSubject', () => {
  it.each([
    ['203.0.113.7', '203.0.113.7'],
    ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2'],
    ['2001:0DB8:0001:0002::9', '2001:db8:1:2'],
    ['2001:db8::1', '2001:db8:0:0'],
    ['::1', '0:0:0:0'],
    ['fe80::1%eth0', 'fe80:0:0:0'],
    ['not an address', 'unknown'],
    ['', 'unknown'],
  ])('counts %s under %s', (address, subject) => {
    expect(addressSubject(address)).toBe(subject);
  });
});

describe('withDeadline', () => {
  it('passes a value and an error through, and rejects work that is too slow', async () => {
    await expect(withDeadline(async () => 'done', 50)).resolves.toBe('done');
    await expect(
      withDeadline(async () => {
        throw new Error('broken');
      }, 50),
    ).rejects.toThrow('broken');
    await expect(withDeadline(() => never<string>(), 5)).rejects.toBeInstanceOf(
      IncidentDeadlineError,
    );
  });
});
