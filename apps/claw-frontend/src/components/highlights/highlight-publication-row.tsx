'use client';

import { HighlightPublicationStatus } from '@claw/shared-types';

import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { HighlightPublicationVisibility } from '@/components/highlights/highlight-publication-visibility';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { HighlightEnumSection } from '@/enums/highlight.enum';
import { useHighlightPublicationRow } from '@/hooks/highlights/use-highlight-publication-row';
import type { HighlightPublicationRowProps } from '@/types/highlight-component.types';
import {
  formatHighlightDate,
  highlightEnumKey,
  highlightErrorMessageKey,
} from '@/utilities/highlight-format.utility';
import {
  highlightYoutubeStudioUrl,
  highlightYoutubeWatchUrl,
} from '@/utilities/highlight-link.utility';
import {
  canCancelHighlightPublication,
  canChangeHighlightVisibility,
  canRetryHighlightPublication,
} from '@/utilities/highlight-publication.utility';

/** One upload of a clip: its state, its reason, and what can still be done. */
export function HighlightPublicationRow({
  publication,
  allowNewWork,
}: HighlightPublicationRowProps): React.ReactElement {
  const row = useHighlightPublicationRow(publication);
  const { t, locale } = row;
  const watchUrl = highlightYoutubeWatchUrl(publication.videoId);
  const studioUrl = highlightYoutubeStudioUrl(publication.videoId);
  return (
    <li className="border-border flex flex-col gap-2 rounded-md border p-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline">
          {t(
            row.scheduledFor !== null && publication.status === HighlightPublicationStatus.PUBLISHED
              ? 'highlights.publication.scheduled'
              : highlightEnumKey(HighlightEnumSection.PUBLICATION_STATUS, publication.status),
          )}
        </Badge>
        <span>{t(highlightEnumKey(HighlightEnumSection.ASPECTS, publication.aspect))}</span>
        {publication.channelTitle === null ? null : (
          <bdi className="text-muted-foreground truncate">{publication.channelTitle}</bdi>
        )}
        {publication.status === HighlightPublicationStatus.UPLOADING ? (
          <span>
            {t('highlights.publication.uploadedPercent', {
              percent: publication.progressPercent,
            })}
          </span>
        ) : null}
      </div>
      {row.scheduledFor === null ? null : (
        <p className="text-xs font-medium">
          {t('highlights.publication.scheduledFor', {
            time: formatHighlightDate(row.scheduledFor, locale),
          })}
        </p>
      )}
      {publication.errorCode === null ? null : (
        <p className="text-destructive text-xs">
          {t(highlightErrorMessageKey(publication.errorCode))}
        </p>
      )}
      {publication.nextAttemptAt === null ? null : (
        <p className="text-muted-foreground text-xs">
          {t('highlights.publication.retriesAt', {
            time: formatHighlightDate(publication.nextAttemptAt, locale),
          })}
        </p>
      )}
      {publication.videoIdRemoved ? (
        <p className="text-muted-foreground text-xs">{t('highlights.publication.linkRemoved')}</p>
      ) : (
        <HighlightPublicationVisibility
          canChange={allowNewWork}
          publication={publication}
          onChange={row.changeVisibility}
          t={t}
        />
      )}
      {row.scheduledFor !== null && allowNewWork && canChangeHighlightVisibility(publication) ? (
        <p className="text-muted-foreground text-xs">
          {t('highlights.publication.pauseScheduleHint')}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {watchUrl === null ? null : (
          <a
            className="touch:py-2 underline"
            href={watchUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            {t('highlights.publication.view')}
          </a>
        )}
        {studioUrl === null ? null : (
          <a
            className="touch:py-2 underline"
            href={studioUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            {t('highlights.publication.studio')}
          </a>
        )}
        {canCancelHighlightPublication(publication) ? (
          <Button variant="outline" size="sm" onClick={row.cancel} disabled={row.isBusy}>
            {t('highlights.publication.cancel')}
          </Button>
        ) : null}
        {allowNewWork && canRetryHighlightPublication(publication) ? (
          <Button variant="outline" size="sm" onClick={row.retry} disabled={row.isBusy}>
            {t('highlights.publication.retry')}
          </Button>
        ) : null}
      </div>
      <ConfirmDialog
        open={row.confirmingRetry}
        onOpenChange={(open) => (open ? undefined : row.dismissRetry())}
        title={t('highlights.publication.retryUnknownTitle')}
        description={t('highlights.publication.retryUnknownDescription')}
        confirmLabel={t('highlights.publication.retryUnknownConfirm')}
        cancelLabel={t('common.cancel')}
        onConfirm={row.confirmRetry}
        isConfirming={row.isBusy}
      />
    </li>
  );
}
