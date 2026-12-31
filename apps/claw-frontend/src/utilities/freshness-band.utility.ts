import { FreshnessBand } from '../enums/freshness-band.enum';

export function computeFreshnessBand(
  lastSyncAt: string | null,
  cadenceSeconds: number,
  multiplier = 3,
): FreshnessBand {
  if (lastSyncAt === null) {
    return FreshnessBand.STALE;
  }
  const parsed = new Date(lastSyncAt).getTime();
  if (Number.isNaN(parsed)) {
    return FreshnessBand.STALE;
  }
  const ageSeconds = (Date.now() - parsed) / 1000;
  if (ageSeconds <= cadenceSeconds) {
    return FreshnessBand.FRESH;
  }
  if (ageSeconds <= cadenceSeconds * multiplier) {
    return FreshnessBand.SLOW;
  }
  return FreshnessBand.STALE;
}
