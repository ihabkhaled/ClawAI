'use client';

import { HighlightPublicationStatus, HighlightVisibility } from '@claw/shared-types';

import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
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
}: HighlightPublicationRowProps): React.ReactElement {
  const row = useHighlightPublicationRow(publication);
  const { t, locale } = row;
  const watchUrl = highlightYoutubeWatchUrl(publication.videoId);
  const studioUrl = highlightYoutubeStudioUrl(publication.videoId);
  return (
    <li className="border-border flex flex-col gap-2 rounded-md border p-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline">
          {t(highlightEnumKey(HighlightEnumSection.PUBLICATION_STATUS, publication.status))}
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
      {canChangeHighlightVisibility(publication) ? (
        <Select
          name={`highlight-visibility-${publication.id}`}
          value={publication.visibility}
          onValueChange={(value) => {
            const next = Object.values(HighlightVisibility).find((item) => item === value);
            if (next !== undefined) {
              row.changeVisibility(next);
            }
          }}
        >
          <SelectTrigger
            className="w-full sm:w-48"
            aria-label={t('highlights.publication.changeVisibility')}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.values(HighlightVisibility).map((item) => (
              <SelectItem key={item} value={item}>
                {t(highlightEnumKey(HighlightEnumSection.VISIBILITY, item))}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <p className="text-muted-foreground text-xs">
          {publication.isAutomatic
            ? t('highlights.publication.automaticPrivate')
            : t(highlightEnumKey(HighlightEnumSection.VISIBILITY, publication.visibility))}
        </p>
      )}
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
        {canRetryHighlightPublication(publication) ? (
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
