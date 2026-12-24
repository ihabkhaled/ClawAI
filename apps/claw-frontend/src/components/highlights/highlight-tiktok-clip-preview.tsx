'use client';

import { Button } from '@/components/ui/button';
import { useHighlightTiktokPreview } from '@/hooks/highlights/use-highlight-tiktok-preview';
import type { HighlightTiktokClipPreviewProps } from '@/types/highlight-tiktok.types';

/** The exact file that would be posted. It never autoplays. */
export function HighlightTiktokClipPreview({
  clip,
  aspect,
  startPlaying,
}: HighlightTiktokClipPreviewProps): React.ReactElement {
  const preview = useHighlightTiktokPreview(clip, aspect, startPlaying);
  const { t } = preview;
  const label = t('highlights.tiktok.previewLabel', { title: clip.title });
  return (
    <div ref={preview.posterRef} className="flex w-full shrink-0 flex-col gap-1 sm:w-40">
      {preview.hasError ? (
        <p role="alert" className="text-destructive text-sm">
          {t('highlights.clips.mediaError')}
        </p>
      ) : null}
      {!preview.hasError && preview.videoUrl !== null ? (
        <video
          key={preview.videoUrl}
          className="max-h-72 w-full rounded-md bg-black"
          src={preview.videoUrl}
          aria-label={label}
          controls
          playsInline
          preload="metadata"
          onError={preview.onMediaError}
        >
          {/* Never switched on by default: a burned-in clip would show its captions twice. */}
          <track
            kind="captions"
            src={preview.captionsUrl ?? undefined}
            srcLang={clip.language}
            label={t('highlights.clips.captionsTrack')}
          />
        </video>
      ) : null}
      {!preview.isPlaying && preview.posterUrl !== null ? (
        // A signed media URL: next/image cannot optimise it.
        <img src={preview.posterUrl} alt="" className="max-h-72 w-full rounded-md object-contain" />
      ) : null}
      {preview.isPlaying ? null : (
        <Button variant="outline" size="sm" onClick={preview.play} aria-label={label}>
          {t('highlights.tiktok.preview')}
        </Button>
      )}
    </div>
  );
}
