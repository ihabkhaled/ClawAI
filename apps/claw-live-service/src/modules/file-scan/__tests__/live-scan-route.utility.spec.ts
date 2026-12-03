// Which scan route a recording takes (ADR-262 addendum): the base64 JSON route up to its own limit, the stream route
// up to file-service's stream cap, and nothing above (refused, never skipped).

import { FILE_SCAN_MAX_BYTES, FILE_SCAN_STREAM_MAX_BYTES } from '../constants/file-scan.constants';
import { LiveScanRoute } from '../enums/live-scan-route.enum';
import { liveScanRouteOf } from '../utilities/live-scan-route.utility';

describe('liveScanRouteOf', () => {
  it.each([
    [1, LiveScanRoute.JSON],
    [FILE_SCAN_MAX_BYTES, LiveScanRoute.JSON],
    [FILE_SCAN_MAX_BYTES + 1, LiveScanRoute.STREAM],
    [FILE_SCAN_STREAM_MAX_BYTES, LiveScanRoute.STREAM],
    [FILE_SCAN_STREAM_MAX_BYTES + 1, LiveScanRoute.TOO_LARGE],
    [Number.MAX_SAFE_INTEGER, LiveScanRoute.TOO_LARGE],
  ])('%d bytes take the %s route', (size, route) => {
    expect(liveScanRouteOf(size)).toBe(route);
  });

  it('the stream cap is the one file-service enforces (1,600,000,000)', () => {
    expect(FILE_SCAN_STREAM_MAX_BYTES).toBe(1_600_000_000);
  });
});
