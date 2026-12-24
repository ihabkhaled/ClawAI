import { HighlightYoutubeAvailability } from '@claw/shared-types';
import type { HighlightJobDetail } from '@claw/shared-types';
import { useState } from 'react';

import { useTiktokAccounts } from '@/hooks/highlights/use-tiktok-accounts';
import type { UseHighlightTiktokEntryResult } from '@/types/highlight-tiktok.types';
import type { HighlightPublishTarget } from '@/types/highlight.types';
import { needsOwnYoutubeChannel } from '@/utilities/highlight-clip.utility';

/**
 * Where "Post to TikTok" is offered and which clips the open form is for. Posting is new work
 * (ADR-242); a YouTube-link job also needs the user's own channel, like the YouTube upload.
 */
export function useHighlightTiktokEntry(
  job: HighlightJobDetail | null,
  canCreate: boolean,
): UseHighlightTiktokEntryResult {
  const linked = useTiktokAccounts(canCreate);
  const [target, setTarget] = useState<HighlightPublishTarget | null>(null);
  const isOn = canCreate && linked.availability === HighlightYoutubeAvailability.AVAILABLE;
  const needsChannel = job !== null && needsOwnYoutubeChannel(job);
  return {
    canPost: isOn && job !== null && !needsChannel,
    needsOwnChannel: isOn && needsChannel,
    target,
    open: setTarget,
    close: () => setTarget(null),
  };
}
