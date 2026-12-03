import { FILE_SCAN_MAX_BYTES, FILE_SCAN_STREAM_MAX_BYTES } from '../constants/file-scan.constants';
import { LiveScanRoute } from '../enums/live-scan-route.enum';

/** The scan route of a file of `size` bytes. */
export function liveScanRouteOf(size: number): LiveScanRoute {
  if (size <= FILE_SCAN_MAX_BYTES) return LiveScanRoute.JSON;
  return size <= FILE_SCAN_STREAM_MAX_BYTES ? LiveScanRoute.STREAM : LiveScanRoute.TOO_LARGE;
}
