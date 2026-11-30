import type { HighlightPauseReason } from '@claw/shared-types';

import type { HighlightSplitOpenKind } from '../enums/highlight-split-open-kind.enum';

export type HighlightSplitOpen =
  | { kind: HighlightSplitOpenKind.OPEN }
  | { kind: HighlightSplitOpenKind.CHARGED }
  | { kind: HighlightSplitOpenKind.PAUSED; reason: HighlightPauseReason };
