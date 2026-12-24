import { HighlightTiktokPostStatus } from '@claw/shared-types';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { HighlightEnumSection } from '@/enums/highlight.enum';
import { useHighlightTiktokPostRow } from '@/hooks/highlights/use-highlight-tiktok-post-row';
import type { HighlightTiktokPostRowProps } from '@/types/highlight-tiktok.types';
import {
  formatHighlightDate,
  highlightEnumKey,
  highlightErrorMessageKey,
} from '@/utilities/highlight-format.utility';
import { highlightTiktokFailReasonKey } from '@/utilities/highlight-tiktok.utility';

/** One post: its state, its time, its reason, and a cancel while TikTok does not have it yet. */
export function HighlightTiktokPostRow({
  post,
  clipTitle,
  locale,
}: HighlightTiktokPostRowProps): React.ReactElement {
  const row = useHighlightTiktokPostRow(post);
  const { t } = row;
  // A reason TikTok gave that has its own sentence replaces the general line: it says what to do.
  const reasonKey = highlightTiktokFailReasonKey(post.failReason);
  return (
    <li className="border-border flex flex-col gap-2 rounded-md border p-2 text-sm">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Badge variant="outline">
          {t(highlightEnumKey(HighlightEnumSection.TIKTOK_STATUS, post.status))}
        </Badge>
        <bdi className="min-w-0 flex-1 truncate font-medium">
          {post.title || clipTitle || t('highlights.tiktok.untitledClip')}
        </bdi>
        <span className="text-muted-foreground">
          {t(highlightEnumKey(HighlightEnumSection.TIKTOK_PRIVACY, post.privacyLevel))}
        </span>
        {post.accountNickname === null ? null : (
          <bdi className="text-muted-foreground truncate">{post.accountNickname}</bdi>
        )}
      </div>
      <p className="text-xs font-medium">
        {post.publishedAt === null
          ? t('highlights.tiktok.scheduledFor', {
              time: formatHighlightDate(post.publishAt, locale),
            })
          : t('highlights.tiktok.postedAt', {
              time: formatHighlightDate(post.publishedAt, locale),
            })}
      </p>
      {post.status === HighlightTiktokPostStatus.PROCESSING ? (
        <p className="text-muted-foreground text-xs">{t('highlights.tiktok.processingHint')}</p>
      ) : null}
      {post.status === HighlightTiktokPostStatus.PUBLISHED ? (
        <p className="text-muted-foreground text-xs">{t('highlights.tiktok.publishedHint')}</p>
      ) : null}
      {post.errorCode === null || reasonKey !== null ? null : (
        <p className="text-destructive text-xs">{t(highlightErrorMessageKey(post.errorCode))}</p>
      )}
      {reasonKey === null ? null : <p className="text-destructive text-xs">{t(reasonKey)}</p>}
      {post.failReason === null || reasonKey !== null ? null : (
        <p className="text-muted-foreground text-xs">
          {t('highlights.tiktok.failReason', { reason: post.failReason })}
        </p>
      )}
      {row.canCancel ? (
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          onClick={row.cancel}
          disabled={row.isBusy}
        >
          {t('highlights.tiktok.cancel')}
        </Button>
      ) : null}
    </li>
  );
}
