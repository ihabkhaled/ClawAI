import {
  HighlightErrorCode,
  HighlightRenditionAspect,
  type HighlightTiktokAccountView,
  HighlightTiktokPostStatus,
  type HighlightTiktokPostView,
  HighlightTiktokPrivacy,
  HighlightYoutubeAccountStatus,
} from '@claw/shared-types';

import type { HighlightTiktokAccount } from '../../../../generated/prisma';
import { toEnumMember } from '../../contracts/utilities/highlight-enum.utility';
import type { HighlightTiktokPostRow } from '../types/highlight-tiktok.types';

export function toHighlightTiktokPostView(row: HighlightTiktokPostRow): HighlightTiktokPostView {
  return {
    id: row.id,
    jobId: row.jobId,
    clipId: row.clipId,
    accountId: row.accountId,
    accountNickname: row.account?.nickname ?? null,
    aspect: toEnumMember(HighlightRenditionAspect, row.aspect) ?? HighlightRenditionAspect.PORTRAIT,
    status: toEnumMember(HighlightTiktokPostStatus, row.status) ?? HighlightTiktokPostStatus.FAILED,
    title: row.title,
    privacyLevel:
      toEnumMember(HighlightTiktokPrivacy, row.privacyLevel) ?? HighlightTiktokPrivacy.SELF_ONLY,
    allowComment: row.allowComment,
    allowDuet: row.allowDuet,
    allowStitch: row.allowStitch,
    yourBrand: row.yourBrand,
    brandedContent: row.brandedContent,
    publishAt: row.publishAt.toISOString(),
    errorCode: row.errorCode === null ? null : toEnumMember(HighlightErrorCode, row.errorCode),
    failReason: row.failReason,
    postId: row.postId,
    createdAt: row.createdAt.toISOString(),
    publishedAt: row.publishedAt?.toISOString() ?? null,
  };
}

export function toHighlightTiktokAccountView(
  account: HighlightTiktokAccount,
): HighlightTiktokAccountView {
  return {
    id: account.id,
    nickname: account.nickname,
    status:
      toEnumMember(HighlightYoutubeAccountStatus, account.status) ??
      HighlightYoutubeAccountStatus.REAUTH_REQUIRED,
    connectedAt: account.createdAt.toISOString(),
  };
}
