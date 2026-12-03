import type { LiveScanRefusalReason } from '../enums/live-scan-refusal-reason.enum';

/** Bytes were refused. It carries the category only: never a file name, a link, a signature or a host. */
export class LiveScanRefusalError extends Error {
  constructor(readonly reason: LiveScanRefusalReason) {
    super(`LIVE_SCAN_${reason}`);
    this.name = 'LiveScanRefusalError';
  }
}
