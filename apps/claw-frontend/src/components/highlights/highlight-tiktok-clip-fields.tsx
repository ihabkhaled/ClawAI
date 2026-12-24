import { HighlightTiktokClipPreview } from '@/components/highlights/highlight-tiktok-clip-preview';
import { Textarea } from '@/components/ui/textarea';
import type { HighlightTiktokSectionProps } from '@/types/highlight-tiktok.types';

/** Every clip that will be sent: what it looks like and the caption it goes out with. */
export function HighlightTiktokClipFields({
  dialog,
}: HighlightTiktokSectionProps): React.ReactElement | null {
  const { t, creator, aspect } = dialog;
  if (creator === null || aspect === null) {
    return null;
  }
  const maxChars = creator.limits.maxTitleChars;
  return (
    <fieldset className="flex min-w-0 flex-col gap-3">
      <legend className="text-sm font-medium">{t('highlights.tiktok.clipsTitle')}</legend>
      {dialog.rows.length === 0 ? (
        <p className="text-sm">{t('highlights.tiktok.noClips')}</p>
      ) : null}
      <ol className="flex flex-col gap-3">
        {dialog.rows.map((row) => (
          <li
            key={row.clip.id}
            className="border-border flex min-w-0 flex-col gap-2 rounded-md border p-2 sm:flex-row"
          >
            <HighlightTiktokClipPreview
              clip={row.clip}
              aspect={aspect}
              startPlaying={dialog.rows.length === 1}
            />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              {row.isTooLong ? (
                <p className="text-destructive text-sm">
                  <bdi className="font-medium">{row.clip.title}</bdi>{' '}
                  {t('highlights.tiktok.tooLong', { seconds: creator.maxVideoDurationSeconds })}
                </p>
              ) : (
                <>
                  <label htmlFor={`highlight-tiktok-title-${row.clip.id}`} className="text-sm">
                    {t('highlights.tiktok.titleLabel', { title: row.clip.title })}
                  </label>
                  <Textarea
                    id={`highlight-tiktok-title-${row.clip.id}`}
                    value={row.title}
                    maxLength={maxChars}
                    dir="auto"
                    onChange={(event) => dialog.setTitle(row.clip.id, event.target.value)}
                  />
                  <p className="text-muted-foreground text-xs">
                    {t('highlights.tiktok.titleCount', {
                      count: row.title.length,
                      max: maxChars,
                    })}
                  </p>
                </>
              )}
            </div>
          </li>
        ))}
      </ol>
    </fieldset>
  );
}
