/** One site's read count in the current speed-limit window. */
export interface HostReadWindow {
  count: number;
  resetInMs: number;
}
