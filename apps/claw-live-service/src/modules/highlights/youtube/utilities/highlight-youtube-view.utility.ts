import {
  HighlightYoutubeAccountStatus,
  type HighlightYoutubeAccountView,
} from '@claw/shared-types';

import { toEnumMember } from '../../contracts/utilities/highlight-enum.utility';
import type { HighlightStoredAccount } from '../types/highlight-youtube-account.types';
import { highlightDownloadScopeGranted } from './highlight-youtube-oauth.utility';

/** A channel name is text its owner chose: control characters become spaces and it is cut. */
export function highlightChannelTitle(title: string | undefined, maxChars: number): string {
  return [...(title ?? '').slice(0, maxChars * 4).replaceAll(/[\p{Cc}\p{Zl}\p{Zp}]/gu, ' ')]
    .slice(0, maxChars)
    .join('')
    .trim();
}

/**
 * What the owner sees of a linked channel. No token, cipher or scope list leaves the server, only
 * whether the optional download permission was granted.
 */
export function toHighlightAccountView(
  account: HighlightStoredAccount,
): HighlightYoutubeAccountView {
  return {
    id: account.id,
    channelId: account.channelId,
    channelTitle: account.channelTitle,
    status:
      toEnumMember(HighlightYoutubeAccountStatus, account.status) ??
      HighlightYoutubeAccountStatus.REAUTH_REQUIRED,
    connectedAt: (account.consentedAt ?? account.createdAt).toISOString(),
    downloadScopeGranted: highlightDownloadScopeGranted(account.scopes),
  };
}
