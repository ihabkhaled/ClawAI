import { HighlightYoutubeAccountStatus } from '@claw/shared-types';
import type { HighlightYoutubeAccountView } from '@claw/shared-types';

/** The linked channels an upload can go to right now. */
export function activeHighlightAccounts(
  accounts: readonly HighlightYoutubeAccountView[],
): HighlightYoutubeAccountView[] {
  return accounts.filter((account) => account.status === HighlightYoutubeAccountStatus.ACTIVE);
}
