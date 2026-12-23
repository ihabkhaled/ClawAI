import { FILE_SCAN_MAX_BYTES } from '../../../../common/constants/file-scan-client.constants';
import { DELIVERY_SETTINGS } from '../delivery.settings';

describe('delivery settings', () => {
  it('pins the defaults', () => {
    const defaults = Object.fromEntries(
      Object.entries(DELIVERY_SETTINGS).map(([name, { default: value }]) => [name, value]),
    );
    expect(defaults).toEqual({
      emailEnabled: true,
      driveEnabled: true,
      platformMediaEnabled: true,
      emailMaxBytes: 10_000_000,
      driveMaxBytes: 15_000_000,
      maxPerHour: 10,
      maxPerDay: 30,
      confirmTtlSeconds: 600,
      timeoutSeconds: 60,
    });
  });

  it('never lets an admin allow a file the malware scan cannot take', () => {
    for (const { max } of [DELIVERY_SETTINGS.emailMaxBytes, DELIVERY_SETTINGS.driveMaxBytes]) {
      expect(Number(max)).toBeLessThanOrEqual(FILE_SCAN_MAX_BYTES);
    }
  });
});
