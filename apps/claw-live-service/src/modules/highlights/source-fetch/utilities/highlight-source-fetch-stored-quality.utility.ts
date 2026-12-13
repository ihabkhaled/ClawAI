import type { HighlightSourceFetchQuality } from '@claw/shared-types';

import {
  HIGHLIGHT_SOURCE_FETCH_DEFAULTS,
  HIGHLIGHT_SOURCE_FETCH_QUALITIES,
} from '../constants/highlight-source-fetch.constants';

/** A stored number as one of the offered qualities; the default for a value the database check would refuse. */
export function highlightSourceFetchStoredQuality(value: number): HighlightSourceFetchQuality {
  return (
    HIGHLIGHT_SOURCE_FETCH_QUALITIES.find((quality) => quality === value) ??
    HIGHLIGHT_SOURCE_FETCH_DEFAULTS.quality
  );
}
