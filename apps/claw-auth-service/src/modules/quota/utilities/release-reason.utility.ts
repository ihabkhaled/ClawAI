import { FeatureReleaseReason } from '../../../generated/prisma';
import { FeatureReleaseCause } from '../enums/feature-release-cause.enum';

/**
 * How a cause is stored. The column only has to tell a failed run (null) from one that did not fail, so a run the
 * platform had no room for is kept as one that was stopped; the log line of the release names it.
 */
export function releaseReasonOf(
  cause: FeatureReleaseCause | undefined,
): FeatureReleaseReason | null {
  switch (cause) {
    case undefined:
      return null;
    case FeatureReleaseCause.HANDED_OVER:
      return FeatureReleaseReason.HANDED_OVER;
    case FeatureReleaseCause.CANCELLED:
    case FeatureReleaseCause.BUSY:
      return FeatureReleaseReason.CANCELLED;
  }
}
