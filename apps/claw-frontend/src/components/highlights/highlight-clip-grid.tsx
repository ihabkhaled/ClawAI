import { HighlightClipStatus } from '@claw/shared-types';
import { Send, Upload } from 'lucide-react';

import { HighlightAutoUploadNote } from '@/components/highlights/highlight-auto-upload-note';
import { HighlightClipCard } from '@/components/highlights/highlight-clip-card';
import { HighlightMaybeSection } from '@/components/highlights/highlight-maybe-section';
import { HighlightOwnYoutubeNote } from '@/components/highlights/highlight-own-youtube-note';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { HighlightClipSort, HighlightEnumSection } from '@/enums/highlight.enum';
import type { HighlightClipGridProps } from '@/types/highlight-component.types';
import {
  canOfferHighlightUpload,
  needsOwnYoutubeChannel,
} from '@/utilities/highlight-clip.utility';
import { highlightEnumKey } from '@/utilities/highlight-format.utility';
import { isHighlightJobTerminal } from '@/utilities/highlight-stream.utility';

/** The clips, one to three columns, sortable and filtered by category. */
export function HighlightClipGrid({ page, job }: HighlightClipGridProps): React.ReactElement {
  const { t, data, visibleClips, categories } = page;
  // Uploading, retrying and changing visibility are new work (ADR-242).
  const canUpload =
    page.access.canCreate &&
    canOfferHighlightUpload(job.youtubeUpload) &&
    page.config.config?.featureAvailable === true;
  const hasReady = data.clips.some((clip) => clip.status === HighlightClipStatus.READY);
  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="highlight-clips-title" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="highlight-clips-title" className="text-base font-semibold">
            {t('highlights.clips.title')}
          </h2>
          {canUpload && hasReady ? (
            <Button
              variant="outline"
              className="gap-1"
              onClick={() => page.openPublish({ clipId: null })}
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              {t('highlights.publication.uploadAll')}
            </Button>
          ) : null}
          {page.tiktok.canPost && hasReady ? (
            <Button
              variant="outline"
              className="gap-1"
              onClick={() => page.tiktok.open({ clipId: null })}
            >
              <Send className="h-4 w-4 rtl:-scale-x-100" aria-hidden="true" />
              {t('highlights.tiktok.postAll')}
            </Button>
          ) : null}
        </div>
        {page.access.canCreate && hasReady && needsOwnYoutubeChannel(job) ? (
          <HighlightOwnYoutubeNote t={t} />
        ) : null}
        {page.tiktok.needsOwnChannel && hasReady ? (
          <p className="text-muted-foreground text-sm">{t('highlights.tiktok.ownChannelNeeded')}</p>
        ) : null}
        {job.autoUploadNote === null || job.autoUploadNote === undefined ? null : (
          <HighlightAutoUploadNote code={job.autoUploadNote} t={t} />
        )}
        {data.clips.length > 1 ? (
          <div className="flex flex-wrap items-center gap-2">
            <Select
              name="highlight-clip-sort"
              value={page.sort}
              onValueChange={(value) =>
                page.setSort(
                  value === HighlightClipSort.TIME
                    ? HighlightClipSort.TIME
                    : HighlightClipSort.RANK,
                )
              }
            >
              <SelectTrigger
                className="w-full sm:w-48"
                aria-label={t('highlights.clips.sortLabel')}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={HighlightClipSort.RANK}>
                  {t('highlights.clips.sortRank')}
                </SelectItem>
                <SelectItem value={HighlightClipSort.TIME}>
                  {t('highlights.clips.sortTime')}
                </SelectItem>
              </SelectContent>
            </Select>
            <div
              role="group"
              aria-label={t('highlights.clips.filterLabel')}
              className="flex flex-wrap gap-2"
            >
              <Button
                size="sm"
                variant={page.category === null ? 'default' : 'outline'}
                aria-pressed={page.category === null}
                onClick={() => page.setCategory(null)}
              >
                {t('highlights.clips.filterAll')}
              </Button>
              {categories.map((category) => (
                <Button
                  key={category}
                  size="sm"
                  variant={page.category === category ? 'default' : 'outline'}
                  aria-pressed={page.category === category}
                  onClick={() => page.setCategory(category)}
                >
                  {t(highlightEnumKey(HighlightEnumSection.CATEGORIES, category))}
                </Button>
              ))}
            </div>
          </div>
        ) : null}
        {data.isClipsLoading ? (
          <p className="text-muted-foreground text-sm">{t('highlights.clips.loading')}</p>
        ) : null}
        {data.isClipsError ? (
          <div role="alert" className="flex flex-wrap items-center gap-2">
            <p className="text-destructive text-sm">{t('highlights.clips.error')}</p>
            <Button variant="outline" size="sm" onClick={data.refresh}>
              {t('common.retry')}
            </Button>
          </div>
        ) : null}
        {!data.isClipsLoading && !data.isClipsError && data.clips.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            {t(
              isHighlightJobTerminal(job)
                ? 'highlights.clips.empty'
                : 'highlights.clips.emptyRunning',
            )}
          </p>
        ) : null}
        <ul className="grid grid-cols-1 items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visibleClips.map((clip) => (
            <HighlightClipCard
              key={clip.id}
              clip={clip}
              canUpload={canUpload}
              allowNewWork={page.access.canCreate}
              isPlaying={page.playingClipId === clip.id}
              onPlay={page.setPlayingClipId}
              onUpload={(clipId) => page.openPublish({ clipId })}
              onPostTiktok={
                page.tiktok.canPost ? (clipId) => page.tiktok.open({ clipId }) : undefined
              }
            />
          ))}
        </ul>
      </section>
      <HighlightMaybeSection job={job} allowNewWork={page.access.canCreate} />
    </div>
  );
}
