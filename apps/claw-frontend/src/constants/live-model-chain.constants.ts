import { HighlightModelApiStyle } from '@claw/shared-types';

import { LiveModelChainKind } from '@/enums/live-model-chain.enum';
import type { LiveModelChainEditorOption, LiveModelRef } from '@/types/live-admin.types';

/** What an older version without councilModelChain runs with (the live-service schema default). */
export const LIVE_COUNCIL_DEFAULT_CHAIN: ReadonlyArray<LiveModelRef> = [
  {
    connector: 'GEMINI',
    model: 'gemini-3.1-flash-lite',
    style: HighlightModelApiStyle.OPENAI_COMPAT,
  },
];

/** The three chain editors, in display order, with the live-service schema limits. */
export const LIVE_MODEL_CHAIN_EDITORS: ReadonlyArray<LiveModelChainEditorOption> = [
  {
    kind: LiveModelChainKind.SUMMARY,
    min: 1,
    max: 5,
    titleKey: 'live.admin.summaryChainTitle',
    hintKey: 'live.admin.summaryChainHint',
    addKey: 'live.admin.addFallback',
  },
  {
    kind: LiveModelChainKind.VISION,
    min: 1,
    max: 5,
    titleKey: 'live.admin.visionChainTitle',
    hintKey: 'live.admin.visionChainHint',
    addKey: 'live.admin.addFallback',
  },
  {
    kind: LiveModelChainKind.COUNCIL,
    min: 1,
    max: 3,
    titleKey: 'live.admin.councilChainTitle',
    hintKey: 'live.admin.councilChainHint',
    addKey: 'live.admin.addAgent',
  },
];
