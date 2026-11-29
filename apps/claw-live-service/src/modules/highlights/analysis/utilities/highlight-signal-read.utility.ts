import type { HighlightSignalSecond } from '../../contracts/types/highlight-signal.types';
import { highlightSignalBucketDataSchema } from '../schemas/highlight-analysis-unit.schema';

/** The seconds of the stored signal buckets, in order. A bucket that does not parse is a gap. */
export function readHighlightSignals(stored: readonly unknown[]): HighlightSignalSecond[] {
  return stored
    .flatMap((data) => {
      const bucket = highlightSignalBucketDataSchema.safeParse(data);
      return bucket.success ? bucket.data.seconds : [];
    })
    .sort((first, second) => first.second - second.second);
}
