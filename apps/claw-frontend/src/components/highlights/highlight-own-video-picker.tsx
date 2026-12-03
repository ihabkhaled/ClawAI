import { HighlightOwnVideoRow } from '@/components/highlights/highlight-own-video-row';
import { Button } from '@/components/ui/button';
import { useHighlightOwnVideoPicker } from '@/hooks/highlights/use-highlight-own-video-picker';
import type { TranslateFunction } from '@/types';

/**
 * "Pick one of my YouTube videos" on step 1, for a user with a connected channel (ADR-260): a small
 * list of the channel's own uploads. Choosing one fills the link field and runs the normal link check.
 */
export function HighlightOwnVideoPicker({
  accountId,
  onPickUrl,
  t,
}: {
  accountId: string;
  onPickUrl: (watchUrl: string) => void;
  t: TranslateFunction;
}): React.ReactElement {
  const picker = useHighlightOwnVideoPicker(accountId, onPickUrl, t);
  const isEmpty =
    picker.isOpen &&
    !picker.isLoading &&
    picker.errorMessage === null &&
    picker.videos.length === 0 &&
    !picker.hasMore;
  return (
    <div className="flex flex-col gap-2" data-testid="highlight-own-video-picker">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="self-start"
        aria-expanded={picker.isOpen}
        aria-controls="highlight-own-videos"
        onClick={picker.toggle}
      >
        {t('highlights.youtube.pickerOpen')}
      </Button>
      {picker.isOpen ? (
        <div
          id="highlight-own-videos"
          role="region"
          aria-label={t('highlights.youtube.pickerTitle')}
          className="border-border flex flex-col gap-2 rounded-lg border p-3"
        >
          <p className="text-muted-foreground text-xs">
            {t('highlights.youtube.pickerStudioHint')}
          </p>
          {picker.isLoading ? (
            <p role="status" className="text-muted-foreground text-sm">
              {t('highlights.youtube.pickerLoading')}
            </p>
          ) : null}
          {picker.errorMessage === null ? null : (
            <div role="alert" className="flex flex-wrap items-center gap-2">
              <p className="text-destructive text-sm">{picker.errorMessage}</p>
              <Button type="button" variant="outline" size="sm" onClick={picker.retry}>
                {t('common.retry')}
              </Button>
            </div>
          )}
          {isEmpty ? (
            <p className="text-muted-foreground text-sm">{t('highlights.youtube.pickerEmpty')}</p>
          ) : null}
          <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto">
            {picker.videos.map((video) => (
              <HighlightOwnVideoRow key={video.videoId} video={video} onPick={picker.pick} t={t} />
            ))}
          </ul>
          {picker.hasMore ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="self-start"
              disabled={picker.isLoadingMore}
              isLoading={picker.isLoadingMore}
              onClick={picker.loadMore}
            >
              {t('highlights.youtube.pickerMore')}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
